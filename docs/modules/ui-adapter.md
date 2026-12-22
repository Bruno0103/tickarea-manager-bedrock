# Módulo: `adapters/uiAdapter.js`

- **Caminho**: `behavior_pack/scripts/adapters/uiAdapter.js`
- **Camada**: Adapter (**ÚNICO arquivo que importa `@minecraft/server-ui`**)
- **Versão Alvo**: `@minecraft/server-ui` `2.4.0` (estável)

## Exportações

### `extractModalValues(fields, formValues)` (pura e testável)
No `@minecraft/server-ui` v2.x, elementos decorativos (`header`, `label`, `divider`) inserem posições `undefined` em `ModalFormResponse.formValues`. Esta função filtra `v !== undefined` e mapeia os valores restantes na ordem exata dos campos interativos (`textField`, `dropdown`, `slider`, `toggle`) para um objeto `{ [field.key]: value }`.

### `createUiAdapter()`
| Método | Wrapper Nativo | Retorno |
|---|---|---|
| `showActionForm(player, { title, body?, buttons })` | `ActionFormData` | `{ canceled, cancelationReason, selectionIndex, buttonId }` |
| `showMessageForm(player, { title, body, button1, button2 })` | `MessageFormData` | `{ canceled, selection, confirmed }` (`confirmed === (selection === 0)`) |
| `showModalForm(player, { title, submitButton?, fields })` | `ModalFormData` | `{ canceled, cancelationReason, values }` |

## Compatibilidade v2.x
Usa exclusivamente os objetos de opções oficiais da v2.x:
- `dropdown(label, items, { defaultValueIndex, tooltip })`
- `slider(label, min, max, { valueStep, defaultValue, tooltip })`
- `textField(label, placeholder, { defaultValue, tooltip })`
- `toggle(label, { defaultValue, tooltip })`
