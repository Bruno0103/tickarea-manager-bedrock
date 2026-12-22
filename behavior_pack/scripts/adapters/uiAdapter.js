/**
 * @fileoverview Sole isolation boundary importing `@minecraft/server-ui` (stable v2.4.0).
 * @module adapters/uiAdapter
 *
 * Critical v2.x stability safeguards:
 * - Uses exclusively `ActionFormData`, `ModalFormData`, and `MessageFormData` (stable track).
 * - Uses exact v2.x `ModalFormData` option objects:
 *   `{ defaultValueIndex, tooltip }`, `{ valueStep, defaultValue, tooltip }`,
 *   `{ defaultValue, tooltip }`.
 * - In v2.x, decorative controls (`header`, `label`, `divider`) emit `undefined` slots inside
 *   `ModalFormResponse.formValues`. `extractModalValues()` strips `undefined` entries and maps
 *   values cleanly to interactive field keys so indices NEVER drift.
 * - In `MessageFormData`, `button1` is index `0` (`confirmed: true`) and `button2` is index `1`.
 */

import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui";

const INTERACTIVE_FIELD_TYPES = new Set(["textField", "dropdown", "slider", "toggle"]);

/**
 * Extracts interactive field values from a v2.x `ModalFormResponse`, immune to `undefined`
 * placeholders emitted by `header()`, `label()`, and `divider()`.
 *
 * Exported as a pure helper so automated tests can validate index mapping directly.
 *
 * @param {Array<{ key?: string, type: string }>} fields
 * @param {Array<boolean | number | string | undefined> | undefined} formValues
 * @returns {Record<string, boolean | number | string>}
 */
export function extractModalValues(fields, formValues) {
  /** @type {Record<string, boolean | number | string>} */
  const out = {};
  const values = Array.isArray(formValues) ? formValues.filter((v) => v !== undefined) : [];
  let cursor = 0;

  for (const field of fields) {
    if (!INTERACTIVE_FIELD_TYPES.has(field.type)) continue;
    if (cursor < values.length && field.key) {
      out[field.key] = values[cursor];
    }
    cursor++;
  }
  return out;
}

/**
 * Creates the production UI adapter wrapping `@minecraft/server-ui` 2.4.0.
 */
export function createUiAdapter() {
  /**
   * Displays an ActionFormData menu with button IDs.
   * @param {import("@minecraft/server").Player} player
   * @param {{ title: string, body?: string, buttons: Array<{ id: string, text: string, icon?: string }> }} descriptor
   */
  async function showActionForm(player, descriptor) {
    const form = new ActionFormData().title(String(descriptor.title ?? ""));
    if (descriptor.body) {
      form.body(String(descriptor.body));
    }
    for (const btn of descriptor.buttons ?? []) {
      if (btn.icon) {
        form.button(String(btn.text), String(btn.icon));
      } else {
        form.button(String(btn.text));
      }
    }

    const response = await form.show(player);
    if (response.canceled) {
      return {
        canceled: true,
        cancelationReason: response.cancelationReason,
        selectionIndex: undefined,
        buttonId: undefined
      };
    }

    const idx = response.selection ?? -1;
    const chosen = descriptor.buttons?.[idx];
    return {
      canceled: false,
      cancelationReason: undefined,
      selectionIndex: idx,
      buttonId: chosen?.id
    };
  }

  /**
   * Displays a two-button MessageFormData confirmation dialog.
   * Note: Bedrock assigns `button1` to `selection === 0` (`confirmed: true`) and `button2` to `1`.
   * @param {import("@minecraft/server").Player} player
   * @param {{ title: string, body: string, button1: string, button2: string }} descriptor
   */
  async function showMessageForm(player, descriptor) {
    const form = new MessageFormData()
      .title(String(descriptor.title ?? ""))
      .body(String(descriptor.body ?? ""))
      .button1(String(descriptor.button1 ?? "Confirmar"))
      .button2(String(descriptor.button2 ?? "Cancelar"));

    const response = await form.show(player);
    if (response.canceled) {
      return { canceled: true, selection: undefined, confirmed: false };
    }
    return {
      canceled: false,
      selection: response.selection,
      confirmed: response.selection === 0
    };
  }

  /**
   * Displays a ModalFormData dialog built from declarative fields using v2.x option objects.
   * @param {import("@minecraft/server").Player} player
   * @param {{
   *   title: string,
   *   submitButton?: string,
   *   fields: Array<{
   *     key?: string,
   *     type: "header" | "label" | "divider" | "textField" | "dropdown" | "slider" | "toggle",
   *     text?: string,
   *     label?: string,
   *     placeholder?: string,
   *     defaultValue?: string | number | boolean,
   *     items?: string[],
   *     defaultValueIndex?: number,
   *     min?: number,
   *     max?: number,
   *     valueStep?: number,
   *     tooltip?: string
   *   }>
   * }} descriptor
   */
  async function showModalForm(player, descriptor) {
    const form = new ModalFormData().title(String(descriptor.title ?? ""));
    const fields = descriptor.fields ?? [];

    for (const field of fields) {
      switch (field.type) {
        case "header":
          form.header(String(field.text ?? ""));
          break;
        case "label":
          form.label(String(field.text ?? ""));
          break;
        case "divider":
          form.divider();
          break;
        case "textField": {
          const opts = {};
          if (field.defaultValue !== undefined) opts.defaultValue = String(field.defaultValue);
          if (field.tooltip !== undefined) opts.tooltip = String(field.tooltip);
          form.textField(
            String(field.label ?? ""),
            String(field.placeholder ?? ""),
            Object.keys(opts).length > 0 ? opts : undefined
          );
          break;
        }
        case "dropdown": {
          const opts = {};
          if (field.defaultValueIndex !== undefined) {
            opts.defaultValueIndex = Number(field.defaultValueIndex);
          }
          if (field.tooltip !== undefined) opts.tooltip = String(field.tooltip);
          form.dropdown(
            String(field.label ?? ""),
            (field.items ?? []).map((it) => String(it)),
            Object.keys(opts).length > 0 ? opts : undefined
          );
          break;
        }
        case "slider": {
          const opts = {};
          if (field.valueStep !== undefined) opts.valueStep = Number(field.valueStep);
          if (field.defaultValue !== undefined) opts.defaultValue = Number(field.defaultValue);
          if (field.tooltip !== undefined) opts.tooltip = String(field.tooltip);
          form.slider(
            String(field.label ?? ""),
            Number(field.min ?? 0),
            Number(field.max ?? 10),
            Object.keys(opts).length > 0 ? opts : undefined
          );
          break;
        }
        case "toggle": {
          const opts = {};
          if (field.defaultValue !== undefined) opts.defaultValue = Boolean(field.defaultValue);
          if (field.tooltip !== undefined) opts.tooltip = String(field.tooltip);
          form.toggle(
            String(field.label ?? ""),
            Object.keys(opts).length > 0 ? opts : undefined
          );
          break;
        }
        default:
          break;
      }
    }

    if (descriptor.submitButton) {
      form.submitButton(String(descriptor.submitButton));
    }

    const response = await form.show(player);
    if (response.canceled) {
      return {
        canceled: true,
        cancelationReason: response.cancelationReason,
        values: {}
      };
    }

    return {
      canceled: false,
      cancelationReason: undefined,
      values: extractModalValues(fields, response.formValues)
    };
  }

  return Object.freeze({
    showActionForm,
    showMessageForm,
    showModalForm,
    extractModalValues
  });
}
