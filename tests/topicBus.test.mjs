import test from "node:test";
import assert from "node:assert/strict";
import { createTopicBus } from "../behavior_pack/scripts/core/topicBus.js";

function createManualScheduler() {
  const queue = [];
  return {
    scheduler: { scheduleNextTick: (cb) => queue.push(cb) },
    runOne: () => {
      const cb = queue.shift();
      if (cb) cb();
    },
    runAll: () => {
      let guard = 0;
      while (queue.length > 0 && guard++ < 100) {
        queue.shift()();
      }
    },
    pending: () => queue.length
  };
}

test("TopicBus delivers asynchronously on next tick, never synchronously", () => {
  const sched = createManualScheduler();
  const bus = createTopicBus({ scheduler: sched.scheduler });
  const received = [];

  bus.subscribe("area.created", (p) => received.push(p), "test");
  bus.publish("area.created", { id: 1 });

  assert.equal(received.length, 0);
  sched.runOne();
  assert.deepEqual(received, [{ id: 1 }]);
});

test("TopicBus supports prefix wildcards, global wildcard, once, and unsubscribe", () => {
  const sched = createManualScheduler();
  const bus = createTopicBus({ scheduler: sched.scheduler });
  const log = [];

  const unsubExact = bus.subscribe("area.created", () => log.push("exact"));
  bus.subscribe("area.*", (_, env) => log.push(`prefix:${env.topic}`));
  bus.subscribe("*", (_, env) => log.push(`all:${env.topic}`));
  bus.once("area.created", () => log.push("once"));

  bus.publish("area.created");
  sched.runAll();
  assert.deepEqual(log, ["exact", "prefix:area.created", "all:area.created", "once"]);

  log.length = 0;
  unsubExact();
  bus.publish("area.created");
  sched.runAll();
  assert.deepEqual(log, ["prefix:area.created", "all:area.created"]);
});

test("TopicBus batches maxEventsPerTick across ticks", () => {
  const sched = createManualScheduler();
  const bus = createTopicBus({ scheduler: sched.scheduler, maxEventsPerTick: 2 });
  const seen = [];

  bus.subscribe("ping", (p) => seen.push(p));
  for (let i = 0; i < 5; i++) bus.publish("ping", i);

  sched.runOne();
  assert.deepEqual(seen, [0, 1]);
  sched.runOne();
  assert.deepEqual(seen, [0, 1, 2, 3]);
  sched.runOne();
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
});

test("TopicBus isolates subscriber errors and counts metrics", () => {
  const sched = createManualScheduler();
  const errs = [];
  const bus = createTopicBus({
    scheduler: sched.scheduler,
    onError: (err, ctx) => errs.push(`${ctx.subscriberName}:${err.message}`)
  });
  const ok = [];

  bus.subscribe("job", () => { throw new Error("boom"); }, "badSub");
  bus.subscribe("job", (p) => ok.push(p), "goodSub");
  bus.publish("job", 42);
  sched.runAll();

  assert.deepEqual(ok, [42]);
  assert.deepEqual(errs, ["badSub:boom"]);
  assert.equal(bus.getMetrics().errors, 1);
  assert.equal(bus.getMetrics().delivered, 1);
});

test("TopicBus drops telemetry first when queue is full", () => {
  const sched = createManualScheduler();
  const bus = createTopicBus({ scheduler: sched.scheduler, maxQueueSize: 16 });
  const seen = [];
  bus.subscribe("important", (p) => seen.push(p));

  for (let i = 0; i < 15; i++) bus.publish("health.metrics.updated", i);
  bus.publish("important", "first");
  bus.publish("important", "second"); // triggers dropping telemetry

  assert.equal(bus.getMetrics().dropped, 1);
  sched.runAll();
  assert.deepEqual(seen, ["first", "second"]);
});
