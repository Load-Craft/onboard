// Routes of the module data (src/tools/data/) for the writes with an undo: the label of a data slot
// (with the slot options a tool reads it from), the restore of a dataset's previous content, and the
// read and the update of one dataset (its definition in place; the cells stay as they are sent), and
// the generation of rows from the saved recipe (expand and regenerate, each keeping the rows that were
// as the previous content).
// The scenarios and the datasets are those of the shop world; the labels and the previous contents
// are seeded by a test. Registration is idempotent per fake.

import type { components } from '../../../src/http/generated/api.js';
import type { Fake, Store } from '../server.js';
import { FakeHttpError } from '../server.js';
import { plantedSlotOptions } from './data.js';
import { SHOP_COLLECTIONS, type ShopFeeder } from '../worlds/shop.js';

const registered = new WeakSet<Fake>();

const LABELS = 'data_write_slot_labels';
const PREVIOUS = 'data_write_previous_feeders';
const USERS = 'data_write_feeder_users';
const HUB_ANSWERS = 'data_write_hub_answers';
const HUB_TURNS = 'data_write_hub_turns';
const COLUMN_PLANS = 'data_write_column_plans';

type HubAnswer = components['schemas']['DataHubMessageResponse'];

/** The next messages to the data hub copilot of the project answer with this proposal. */
export function seedDataHubAnswer(store: Store, projectId: string, answer: HubAnswer): void {
  put(store, HUB_ANSWERS, projectId, answer);
}

/** How many turns of the model the data hub copilot of the project was asked for. */
export function dataHubTurns(store: Store, projectId: string): number {
  return store
    .collection<{ id: string; project_id: string }>(HUB_TURNS)
    .list((turn) => turn.project_id === projectId).length;
}

/** What the next regeneration of a dataset's column answers: the new values, or a failure. */
export interface ColumnPlan {
  /** The values the preview shows (the first rows of the column); default: made from the source. */
  readonly values?: readonly string[];
  /** The answer instead of a regeneration: a status and the `detail` text. */
  readonly failure?: { readonly status: number; readonly detail: string };
}

/** The next regeneration of a column of the dataset answers as planned (any source, preview or not). */
export function seedColumnPlan(store: Store, feederId: string, plan: ColumnPlan): void {
  put(store, COLUMN_PLANS, feederId, plan);
}

interface Stored<T> {
  readonly id: string;
  readonly value: T;
}

function put<T>(store: Store, collection: string, id: string, value: T): void {
  const records = store.collection<Stored<T>>(collection);
  records.delete(id);
  records.insert({ id, value });
}

function read<T>(store: Store, collection: string, id: string): T | undefined {
  return store.collection<Stored<T>>(collection).get(id)?.value;
}

/** The labels of the data slots of a scenario (`null`: the slot has none); the slots are these keys. */
export function seedSlotLabels(
  store: Store,
  scenarioId: string,
  labels: Readonly<Record<string, string | null>>,
): void {
  put(store, LABELS, scenarioId, { ...labels });
}

export function slotLabels(store: Store, scenarioId: string): Record<string, string | null> {
  return { ...(read<Record<string, string | null>>(store, LABELS, scenarioId) ?? {}) };
}

/** What a dataset held before its last change: the fields a restore swaps with the current ones. */
export type PreviousContent = Partial<
  Pick<ShopFeeder, 'content' | 'record_count' | 'content_hash' | 'columns'>
>;

export function seedPreviousContent(
  store: Store,
  feederId: string,
  previous: PreviousContent,
): void {
  put(store, PREVIOUS, feederId, previous);
}

export interface FeederUser {
  readonly id: string;
  readonly kind: 'scenario' | 'composition';
  readonly name: string;
}

/** Who reads a dataset: the scenarios and compositions its `used-in` lists (and the 409 of a delete without force). */
export function seedFeederUsers(
  store: Store,
  feederId: string,
  users: readonly FeederUser[],
): void {
  put(store, USERS, feederId, [...users]);
}

/** `<name>_edit_<UTC yyyyMMddHHmmss>`: the name the backend gives a clone it saves an edit to. */
function cloneName(name: string): string {
  const stamp = new Date().toISOString().replaceAll(/[-:T]/gu, '').slice(0, 14);
  return `${name}_edit_${stamp}`;
}

/**
 * The edit of a dataset that more than one consumer reads (as `used-in` counts them): the backend leaves the
 * dataset as it is and saves the edit to a clone, answering 201 with `rebinding_patch`. `rebind` moves the
 * consumers the backend binds to the clone (a replace of the rows does it for the compositions); the others
 * keep the dataset. Undefined for a dataset with at most one consumer: the edit is made in place.
 */
export function cloneWhenShared(
  store: Store,
  feeder: ShopFeeder,
  edit: Partial<ShopFeeder>,
  rebind: (user: FeederUser) => boolean,
):
  | {
      readonly status: 201;
      readonly body: ShopFeeder & {
        rebinding_patch: { old_feeder_id: string; new_feeder_id: string };
      };
    }
  | undefined {
  const users = read<FeederUser[]>(store, USERS, feeder.id) ?? [];
  if (users.length <= 1) return undefined;
  const clone = store.collection<ShopFeeder>(SHOP_COLLECTIONS.feeders).insert({
    ...feeder,
    name: cloneName(feeder.name),
    ...edit,
    id: store.newId(),
    manually_edited: true,
  });
  put(
    store,
    USERS,
    feeder.id,
    users.filter((user) => !rebind(user)),
  );
  put(store, USERS, clone.id, users.filter(rebind));
  return {
    status: 201,
    body: { ...clone, rebinding_patch: { old_feeder_id: feeder.id, new_feeder_id: clone.id } },
  };
}

function requireProject(store: Store, id: string): void {
  store.collection(SHOP_COLLECTIONS.projects).require(id, `Project not found: ${id}`);
}

type SlotOptions = components['schemas']['SlotOptions'];

export function registerDataWriteRoutes(fake: Fake): void {
  if (registered.has(fake)) return;
  registered.add(fake);

  const requireScenario = (store: Store, projectId: string, scenarioId: string): void => {
    requireProject(store, projectId);
    store.collection(SHOP_COLLECTIONS.scenarios).require(scenarioId, 'Scenario not found');
  };

  fake.route(
    'GET',
    '/api/v1/projects/{project_id}/gatling/scenarios/{scenario_id}/slots/options',
    (req, store) => {
      requireScenario(store, req.params.project_id, req.params.scenario_id);
      const slots = Object.entries(slotLabels(store, req.params.scenario_id)).map(
        ([slot, label]): SlotOptions => ({
          slot,
          label,
          role: 'data',
          columns: [],
          column_specs: [],
          bind_withheld_columns: [],
          never_fabricated_columns: [],
          generated: null,
          generated_rows: null,
          identity_kind: null,
          options: [],
        }),
      );
      return {
        status: 200,
        body: { slots: plantedSlotOptions(store, req.params.scenario_id) ?? slots },
      };
    },
  );

  fake.route(
    'PATCH',
    '/api/v1/projects/{project_id}/data-hub/scenarios/{scenario_id}/slots/{slot}/label',
    (req, store) => {
      requireScenario(store, req.params.project_id, req.params.scenario_id);
      const labels = slotLabels(store, req.params.scenario_id);
      if (!(req.params.slot in labels)) {
        throw new FakeHttpError(404, {
          detail: `Slot '${req.params.slot}' not found in scenario`,
        });
      }
      const raw = (req.body as { label?: unknown }).label;
      const label = typeof raw === 'string' ? raw : '';
      if (label.length < 1 || label.length > 200) {
        throw new FakeHttpError(422, {
          detail: [{ loc: ['body', 'label'], msg: 'label 1-200 chars', type: 'value_error' }],
        });
      }
      labels[req.params.slot] = label;
      put(store, LABELS, req.params.scenario_id, labels);
      return { status: 200, body: { slot: req.params.slot, label } };
    },
  );

  fake.route(
    'POST',
    '/api/v1/projects/{project_id}/gatling/feeders/{feeder_id}/restore-previous',
    (req, store) => {
      requireProject(store, req.params.project_id);
      const feeders = store.collection<ShopFeeder>(SHOP_COLLECTIONS.feeders);
      const feeder = feeders.require(req.params.feeder_id, 'Feeder not found');
      const previous = read<PreviousContent>(store, PREVIOUS, feeder.id);
      if (previous === undefined) {
        throw new FakeHttpError(409, { detail: 'No previous feeder revision available' });
      }
      // a second call switches back: the content swapped out becomes the previous one
      const leaving: PreviousContent = {
        content: feeder.content,
        record_count: feeder.record_count,
        content_hash: feeder.content_hash,
        columns: feeder.columns,
      };
      const restored = feeders.update(feeder.id, { ...previous });
      put(store, PREVIOUS, feeder.id, leaving);
      return { status: 200, body: { ...restored } };
    },
  );

  // One dataset with its cells (the list carries none).
  fake.route('GET', '/api/v1/projects/{project_id}/gatling/feeders/{feeder_id}', (req, store) => {
    requireProject(store, req.params.project_id);
    const feeder = store
      .collection<ShopFeeder>(SHOP_COLLECTIONS.feeders)
      .require(req.params.feeder_id, 'Feeder not found');
    return { status: 200, body: { ...feeder } };
  });

  fake.route(
    'GET',
    '/api/v1/projects/{project_id}/gatling/feeders/{feeder_id}/used-in',
    (req, store) => {
      requireProject(store, req.params.project_id);
      store
        .collection<ShopFeeder>(SHOP_COLLECTIONS.feeders)
        .require(req.params.feeder_id, 'Feeder not found');
      const users = read<FeederUser[]>(store, USERS, req.params.feeder_id) ?? [];
      return {
        status: 200,
        body: {
          feeder_id: req.params.feeder_id,
          consumers: users.map((user) => ({
            id: user.id,
            kind: user.kind,
            name: user.name,
            rows_note: 'all rows',
            usage: 'all' as const,
          })),
          scenarios: users
            .filter((user) => user.kind === 'scenario')
            .map((user) => ({ id: user.id, name: user.name })),
        },
      };
    },
  );

  // The data hub copilot: answers with the proposal a test planted, else with one resize of the first
  // dataset; every message counts as a turn of the model.
  fake.route('POST', '/api/v1/projects/{project_id}/data-hub/messages', (req, store) => {
    requireProject(store, req.params.project_id);
    store
      .collection<{ id: string; project_id: string }>(HUB_TURNS)
      .insert({ id: store.newId(), project_id: req.params.project_id });
    const planted = read<HubAnswer>(store, HUB_ANSWERS, req.params.project_id);
    const [first] = store.collection<ShopFeeder>(SHOP_COLLECTIONS.feeders).list();
    return {
      status: 200,
      body: planted ?? {
        reply: 'Resize the first dataset.',
        actions:
          first === undefined
            ? []
            : [{ kind: 'resize' as const, dataset_id: first.id, rows: 1000 }],
        chips: ['How many rows does the run need?'],
        issues: [],
      },
    };
  });

  // A dataset still read by a scenario or a composition is refused (409 with its consumers) unless `force`.
  fake.route(
    'DELETE',
    '/api/v1/projects/{project_id}/gatling/feeders/{feeder_id}',
    (req, store) => {
      requireProject(store, req.params.project_id);
      const feeders = store.collection<ShopFeeder>(SHOP_COLLECTIONS.feeders);
      feeders.require(req.params.feeder_id, 'Feeder not found');
      const users = read<FeederUser[]>(store, USERS, req.params.feeder_id) ?? [];
      if (users.length > 0 && req.query['force'] !== 'true') {
        throw new FakeHttpError(409, {
          detail: {
            message: 'Dataset is still used',
            consumers: users.map(({ id, kind, name }) => ({ id, kind, name })),
          },
        });
      }
      feeders.delete(req.params.feeder_id);
      return { status: 200, body: { message: 'Feeder deleted' } };
    },
  );

  // The update of a dataset is its whole document, in place: a field left out goes back to its
  // default, as the backend does (the cells too: `content` left out empties the dataset). A dataset
  // several consumers read stays as it is: the edit goes to a clone (its new name, when it renames),
  // and nothing is rebound.
  fake.route('PUT', '/api/v1/projects/{project_id}/gatling/feeders/{feeder_id}', (req, store) => {
    requireProject(store, req.params.project_id);
    const feeders = store.collection<ShopFeeder>(SHOP_COLLECTIONS.feeders);
    const feeder = feeders.require(req.params.feeder_id, 'Feeder not found');
    const body = req.body as components['schemas']['UpdateFeederBody'];
    const content = body.content ?? '';
    const edit = {
      description: body.description ?? null,
      content: content === '' ? null : content,
      record_count: body.record_count ?? 0,
      columns: [...(body.columns ?? [])],
      ...(body.file_name == null ? {} : { file_name: body.file_name }),
    };
    const cloned = cloneWhenShared(
      store,
      feeder,
      body.name === feeder.name ? edit : { ...edit, name: body.name },
      () => false,
    );
    if (cloned !== undefined) return cloned;
    const updated = feeders.update(feeder.id, { ...edit, name: body.name, manually_edited: true });
    return { status: 200, body: { ...updated } };
  });

  // The rows a recipe makes: one synthetic line per row; the rows that were become the previous
  // content, so `restore-previous` brings them back.
  const generate = (store: Store, feeder: ShopFeeder, rows: number): ShopFeeder => {
    if (!feeder.has_recipe) {
      throw new FakeHttpError(400, { detail: 'Feeder has no stored recipe' });
    }
    put(store, PREVIOUS, feeder.id, {
      content: feeder.content,
      record_count: feeder.record_count,
      content_hash: feeder.content_hash,
      columns: feeder.columns,
    } satisfies PreviousContent);
    const header = feeder.columns.join(',');
    const line = feeder.columns.map(() => 'generated').join(',');
    return store.collection<ShopFeeder>(SHOP_COLLECTIONS.feeders).update(feeder.id, {
      content: [header, ...Array.from({ length: rows }, () => line)].join('\n'),
      record_count: rows,
      content_hash: `generated-${String(rows)}`,
      manually_edited: false,
    });
  };

  fake.route(
    'POST',
    '/api/v1/projects/{project_id}/gatling/feeders/{feeder_id}/expand',
    (req, store) => {
      requireProject(store, req.params.project_id);
      const feeder = store
        .collection<ShopFeeder>(SHOP_COLLECTIONS.feeders)
        .require(req.params.feeder_id, 'Feeder not found');
      const body = req.body as components['schemas']['ExpandFeederBody'];
      if (body.target_rows <= feeder.record_count) {
        throw new FakeHttpError(400, { detail: 'target_rows must exceed the current row count' });
      }
      return { status: 200, body: { ...generate(store, feeder, body.target_rows) } };
    },
  );

  fake.route(
    'POST',
    '/api/v1/projects/{project_id}/gatling/feeders/{feeder_id}/regenerate',
    (req, store) => {
      requireProject(store, req.params.project_id);
      const feeder = store
        .collection<ShopFeeder>(SHOP_COLLECTIONS.feeders)
        .require(req.params.feeder_id, 'Feeder not found');
      const body = req.body as components['schemas']['RegenerateFeederBody'];
      return {
        status: 200,
        body: { ...generate(store, feeder, body.rows ?? feeder.record_count) },
      };
    },
  );

  // One column of the rows made again from a source. `preview_only` answers the first 20 rows and
  // saves nothing; otherwise the rows that were become the previous content and the dataset answers.
  // A column the dataset marks as a credential is refused, an unknown column too (the backend's 400).
  fake.route(
    'POST',
    '/api/v1/projects/{project_id}/gatling/feeders/{feeder_id}/regenerate-column',
    (req, store) => {
      requireProject(store, req.params.project_id);
      const feeder = store
        .collection<ShopFeeder>(SHOP_COLLECTIONS.feeders)
        .require(req.params.feeder_id, 'Feeder not found');
      const body = req.body as components['schemas']['RegenerateFeederColumnBody'];
      const plan = read<ColumnPlan>(store, COLUMN_PLANS, feeder.id);
      if (plan?.failure !== undefined) {
        throw new FakeHttpError(plan.failure.status, { detail: plan.failure.detail });
      }
      if (!feeder.columns.includes(body.column_name)) {
        throw new FakeHttpError(400, { detail: `Unknown feeder column: ${body.column_name}` });
      }
      if (feeder.column_semantics[body.column_name] === 'credential') {
        throw new FakeHttpError(400, {
          detail: `Column '${body.column_name}' carries a secret and cannot be regenerated`,
        });
      }
      const config = (body.config ?? {}) as Record<string, unknown>;
      if (body.source === 'enum' && !Array.isArray(config['values'])) {
        throw new FakeHttpError(400, { detail: 'enum regeneration requires config.values' });
      }
      const value = (index: number): string => {
        const planned = plan?.values?.[index];
        if (planned !== undefined) return planned;
        if (body.source === 'enum') {
          const values = config['values'] as string[];
          return String(values[index % values.length]);
        }
        return `${body.source}-${String(index)}`;
      };
      if (body.preview_only) {
        const shown = Math.min(20, plan?.values?.length ?? feeder.record_count);
        return {
          status: 200,
          body: {
            feeder_id: feeder.id,
            column_name: body.column_name,
            preview_rows: Array.from({ length: shown }, (_, index) => ({
              [body.column_name]: value(index),
            })),
            warnings: [],
          },
        };
      }
      put(store, PREVIOUS, feeder.id, {
        content: feeder.content,
        record_count: feeder.record_count,
        content_hash: feeder.content_hash,
        columns: feeder.columns,
      } satisfies PreviousContent);
      const header = feeder.columns.join(',');
      const lines = Array.from({ length: feeder.record_count }, (_, index) =>
        feeder.columns
          .map((column) => (column === body.column_name ? value(index) : 'kept'))
          .join(','),
      );
      const updated = store.collection<ShopFeeder>(SHOP_COLLECTIONS.feeders).update(feeder.id, {
        content: [header, ...lines].join('\n'),
        content_hash: `column-${body.column_name}-${body.source}`,
        manually_edited: true,
      });
      return { status: 200, body: { ...updated } };
    },
  );
}
