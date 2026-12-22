/**
 * @fileoverview Asynchronous Pub/Sub Topic Bus with tick-budgeted batching and fault isolation.
 * @module core/topicBus
 *
 * Guarantees:
 * - Zero synchronous re-entrant cascades: `publish()` strictly enqueues and schedules flush via
 *   `scheduler.scheduleNextTick`.
 * - Bounded RAM: drops oldest non-critical telemetry messages if queue exceeds `maxQueueSize`.
 * - Tick safety for low-end hardware (Galaxy A03s): processes at most `maxEventsPerTick` messages
 *   per tick and reschedules remaining work to the following tick.
 * - Fault isolation: exceptions (sync or async rejections) in one subscriber never halt delivery
 *   to other subscribers.
 */

/**
 * @typedef {Object} TopicEnvelope
 * @property {number} id - Monotonic sequence identifier.
 * @property {string} topic - Canonical topic name.
 * @property {any} payload - Event payload.
 * @property {Object} meta - Optional metadata (source, correlationId, etc.).
 * @property {number} timestamp - Epoch ms when published.
 */

/**
 * @typedef {Object} TopicBusScheduler
 * @property {(callback: () => void) => unknown} scheduleNextTick
 */

/**
 * Checks whether a subscription pattern matches a published topic.
 * Supports exact match, prefix wildcard (`"area.*"`), and global wildcard (`"*"`).
 * @param {string} pattern
 * @param {string} topic
 * @returns {boolean}
 */
function matchesPattern(pattern, topic) {
  if (pattern === "*") return true;
  if (pattern === topic) return true;
  if (pattern.endsWith(".*")) {
    const prefix = pattern.slice(0, -1); // retains trailing dot
    return topic.startsWith(prefix);
  }
  return false;
}

/**
 * Checks if a topic is considered droppable telemetry under queue saturation.
 * @param {string} topic
 * @returns {boolean}
 */
function isDroppableTelemetry(topic) {
  return topic === "health.metrics.updated" || topic === "audit.event";
}

/**
 * Creates a shallow frozen envelope so subscribers cannot accidentally mutate shared messages.
 * @param {number} id
 * @param {string} topic
 * @param {any} payload
 * @param {Object} meta
 * @returns {Readonly<TopicEnvelope>}
 */
function makeEnvelope(id, topic, payload, meta) {
  const safeMeta = meta && typeof meta === "object" ? Object.freeze({ ...meta }) : Object.freeze({});
  return Object.freeze({
    id,
    topic,
    payload,
    meta: safeMeta,
    timestamp: Date.now()
  });
}

/**
 * Creates an independent asynchronous Pub/Sub Topic Bus instance.
 * @param {Object} options
 * @param {TopicBusScheduler} options.scheduler - Next-tick scheduler adapter.
 * @param {number} [options.maxQueueSize=256] - Maximum queued envelopes before shedding load.
 * @param {number} [options.maxEventsPerTick=24] - Max messages dispatched per flush batch.
 * @param {(err: unknown, context: { topic: string, subscriberName: string }) => void} [options.onError]
 */
export function createTopicBus(options) {
  const scheduler = options?.scheduler;
  if (!scheduler || typeof scheduler.scheduleNextTick !== "function") {
    throw new Error("createTopicBus requires a scheduler with scheduleNextTick(fn).");
  }

  const maxQueueSize = Math.max(16, Math.floor(options.maxQueueSize ?? 256));
  const maxEventsPerTick = Math.max(1, Math.floor(options.maxEventsPerTick ?? 24));
  const onError =
    typeof options.onError === "function"
      ? options.onError
      : (err, ctx) => {
          console.warn(`[TickArea:TopicBus] Error in ${ctx.subscriberName} for "${ctx.topic}": ${err}`);
        };

  /** @type {Array<{ id: number, pattern: string, handler: Function, name: string }>} */
  const subscriptions = [];
  /** @type {Readonly<TopicEnvelope>[]} */
  const queue = [];

  let nextSubId = 1;
  let nextMsgId = 1;
  let flushScheduled = false;

  const metrics = {
    published: 0,
    delivered: 0,
    dropped: 0,
    errors: 0
  };

  function scheduleFlush() {
    if (flushScheduled || queue.length === 0) return;
    flushScheduled = true;
    scheduler.scheduleNextTick(() => {
      flushScheduled = false;
      flush(maxEventsPerTick);
    });
  }

  /**
   * Subscribes to an exact topic, prefix wildcard (`"area.*"`), or global wildcard (`"*"`).
   * @param {string} topic
   * @param {(payload: any, envelope: Readonly<TopicEnvelope>) => unknown} handler
   * @param {string} [subscriberName="anonymous"]
   * @returns {() => void} Unsubscribe callback.
   */
  function subscribe(topic, handler, subscriberName = "anonymous") {
    if (typeof topic !== "string" || topic.length === 0) {
      throw new Error("Topic must be a non-empty string.");
    }
    if (typeof handler !== "function") {
      throw new Error("Subscriber handler must be a function.");
    }
    const id = nextSubId++;
    subscriptions.push({ id, pattern: topic, handler, name: subscriberName });
    return () => {
      const idx = subscriptions.findIndex((s) => s.id === id);
      if (idx !== -1) subscriptions.splice(idx, 1);
    };
  }

  /**
   * Subscribes to a topic for a single delivery, then automatically unsubscribes.
   * @param {string} topic
   * @param {(payload: any, envelope: Readonly<TopicEnvelope>) => unknown} handler
   * @param {string} [subscriberName="anonymous:once"]
   * @returns {() => void}
   */
  function once(topic, handler, subscriberName = "anonymous:once") {
    let active = true;
    const unsub = subscribe(
      topic,
      (payload, envelope) => {
        if (!active) return;
        active = false;
        unsub();
        return handler(payload, envelope);
      },
      subscriberName
    );
    return () => {
      active = false;
      unsub();
    };
  }

  /**
   * Enqueues a topic message for asynchronous dispatch on the next tick.
   * @param {string} topic
   * @param {any} [payload]
   * @param {Object} [meta]
   * @returns {number} Envelope sequence ID (or -1 if dropped due to full queue).
   */
  function publish(topic, payload = undefined, meta = undefined) {
    if (typeof topic !== "string" || topic.length === 0) {
      throw new Error("Topic must be a non-empty string.");
    }

    if (queue.length >= maxQueueSize) {
      const dropIdx = queue.findIndex((env) => isDroppableTelemetry(env.topic));
      if (dropIdx !== -1) {
        queue.splice(dropIdx, 1);
        metrics.dropped++;
      } else if (isDroppableTelemetry(topic)) {
        metrics.dropped++;
        return -1;
      } else {
        queue.shift();
        metrics.dropped++;
      }
    }

    const id = nextMsgId++;
    queue.push(makeEnvelope(id, topic, payload, meta));
    metrics.published++;
    scheduleFlush();
    return id;
  }

  /**
   * Flushes up to `maxBatch` queued envelopes. Reschedules automatically if messages remain.
   * @param {number} [maxBatch=maxEventsPerTick]
   * @returns {number} Number of envelopes processed in this flush.
   */
  function flush(maxBatch = maxEventsPerTick) {
    const budget = Math.max(1, Math.floor(maxBatch));
    let processed = 0;

    while (processed < budget && queue.length > 0) {
      const envelope = queue.shift();
      processed++;
      // Snapshot matching subscriptions so subscribe/unsubscribe inside handlers stays safe
      const targets = subscriptions.filter((sub) => matchesPattern(sub.pattern, envelope.topic));
      for (const sub of targets) {
        try {
          const result = sub.handler(envelope.payload, envelope);
          metrics.delivered++;
          if (result && typeof result.then === "function") {
            result.catch((err) => {
              metrics.errors++;
              onError(err, { topic: envelope.topic, subscriberName: sub.name });
            });
          }
        } catch (err) {
          metrics.errors++;
          onError(err, { topic: envelope.topic, subscriberName: sub.name });
        }
      }
    }

    if (queue.length > 0) {
      scheduleFlush();
    }
    return processed;
  }

  /**
   * Returns a read-only telemetry snapshot of bus activity.
   * @returns {{ published: number, delivered: number, dropped: number, errors: number, queueDepth: number, subscriberCount: number }}
   */
  function getMetrics() {
    return {
      published: metrics.published,
      delivered: metrics.delivered,
      dropped: metrics.dropped,
      errors: metrics.errors,
      queueDepth: queue.length,
      subscriberCount: subscriptions.length
    };
  }

  /**
   * Clears all subscriptions and queued envelopes.
   */
  function clear() {
    subscriptions.length = 0;
    queue.length = 0;
    flushScheduled = false;
  }

  return Object.freeze({
    subscribe,
    once,
    publish,
    flush,
    getMetrics,
    clear
  });
}
