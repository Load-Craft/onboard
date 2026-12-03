// The part of the `claude-code` module the mod imports. Claude Code writes the full declarations
// beside a mod only when it loads the mod from a folder in an interactive session, so type
// checking here (and in CI) uses this subset; it follows `UpdateFunction`, `ReadFunction`,
// `AtomFunction`, `StateRef` and `StateFamily` of the declarations of Claude Code 2.1.325. `PluginState` is filled in by
// mod/types/index.d.ts.
declare module 'claude-code' {
  export interface PluginState {}

  /** A key of `PluginState` that holds one value per `id` (a section of the panel). */
  export type StateFamily<T> = { readonly byId: T };

  type StateValue<P extends keyof PluginState & string, K extends keyof PluginState[P] & string> =
    PluginState[P][K] extends StateFamily<infer Member> ? Member : PluginState[P][K];

  export interface Atom<T> {
    readonly initial: T;
  }

  export function atom<
    P extends keyof PluginState & string,
    K extends keyof PluginState[P] & string,
  >(
    ref: { readonly plugin: P; readonly key: K; readonly id?: string },
    initial: StateValue<P, K>,
  ): Atom<StateValue<P, K>>;

  /** A reference to a value by name; a family key needs the `id` of its member. */
  export type StateRef<
    P extends keyof PluginState & string,
    K extends keyof PluginState[P] & string,
  > = { readonly plugin: P; readonly key: K } & (PluginState[P][K] extends StateFamily<unknown>
    ? { readonly id: string }
    : { readonly id?: undefined });

  export function read<T>($: unknown, source: Atom<T>): Promise<T>;
  export function read<
    P extends keyof PluginState & string,
    K extends keyof PluginState[P] & string,
  >($: unknown, source: StateRef<P, K>): Promise<StateValue<P, K> | undefined>;

  export function update<T>($: unknown, target: Atom<T>, change: (value: T) => T): Promise<T>;
  export function update<
    P extends keyof PluginState & string,
    K extends keyof PluginState[P] & string,
  >(
    $: unknown,
    target: StateRef<P, K>,
    change: (value: StateValue<P, K> | undefined) => StateValue<P, K>,
  ): Promise<StateValue<P, K>>;
}
