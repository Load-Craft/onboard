// Texts of the tools of module traffic, English: the key set of traffic.pl.ts. A key starts with the
// name of a tool of the module (`traffic_list.`) or with `traffic.` for a text its tools share.

import type { Entry } from './core.js';

export const trafficEn = {
  'traffic_get_push_setup.header': 'Push setup of production traffic',
  'traffic_get_push_setup.warning': 'warning: {text}',
  'traffic_get_push_setup.no_address':
    'The address of the LoadCraft server is not set, so senders cannot push yet: set LOADCRAFT_PUBLIC_BASE_URL (http(s)://host[:port]) in the .env of the LoadCraft server (not of the application under test) and restart the server. Until then the scripts below carry https://YOUR-LOADCRAFT-ADDRESS: replace it with that address.',
  'traffic_get_push_setup.address': 'address: {url}',
  'traffic_get_push_setup.command': 'command: {command}',
  'traffic_get_push_setup.scripts': 'scripts ({count}):',
  'traffic_get_push_setup.script_run': 'Run: {command}',
  'traffic_get_push_setup.count': '{count}',
  'traffic_get_push_setup.count_first': '{count}, first {shown}',
  'traffic_get_push_setup.windows': 'excluded run windows ({counted}): {windows}',
  'traffic_get_push_setup.runs': 'runs without a window ({counted}): {runs}',
  'traffic_get_push_setup.run': '{run} from {at}',
  'traffic_get_push_setup.run_on': '{run} from {at} on {target}',
  'traffic_get_push_setup.tokens': 'push tokens ({count}, {active} active):',
  'traffic_get_push_setup.tokens_none':
    'push tokens: none (a token is created in the LoadCraft application, not by this plugin)',
  'traffic_get_push_setup.tokens_unavailable': 'push tokens: unavailable',
  'traffic_get_push_setup.tokens_more': '(+{count} more)',
  'traffic_get_push_setup.token': '{label} ({prefix}…)',
  'traffic_get_push_setup.token_created': 'created {day}',
  'traffic_get_push_setup.token_revoked': 'revoked {day}',
  'traffic_get_push_setup.token_used': 'last used {at}',
  'traffic_get_push_setup.token_unused': 'never used',
  'traffic_get_push_setup.limits':
    'limits: {packets} packets per token per hour, a window up to {days} days, up to {rows} rows and {routes} routes, a packet up to {mb} MB',
  'traffic_list_snapshots.header': 'Traffic snapshots ({count}, newest first):',
  'traffic_list_snapshots.file': 'uploaded as a file',
  'traffic_list_snapshots.pushed': 'pushed',
  'traffic_list_snapshots.pushed_by': 'pushed by {label}',
  'traffic_list_snapshots.pulled': 'pulled through a monitoring connection',
  'traffic_list_snapshots.counts':
    '{unit} per {bucket}, {routes} routes, {rows} rows, {total} in total',
  'traffic_list_snapshots.unit.requests': 'requests',
  'traffic_list_snapshots.unit.sessions': 'sessions',
  'traffic_list_snapshots.id_quality': 'id {id}; quality: {quality}',
  'traffic_list_snapshots.buckets': { one: '{count} bucket', other: '{count} buckets' },
  'traffic_list_snapshots.gaps': { one: '{count} gap', other: '{count} gaps' },
  'traffic_list_snapshots.partials': '{count} partial',
  'traffic_list_snapshots.resets': '{count} resets',
  'traffic_list_snapshots.unusable': '{count} unusable',
  'traffic_list_snapshots.session_profile': 'with a session profile',
  'traffic_list_snapshots.more': 'showing the first {shown} of {total}',
  'traffic_list_snapshots.limits':
    'limits: up to {kept} snapshots kept per sender, a window up to {days} days',
  'traffic_list_snapshots.empty':
    'No traffic snapshots yet; traffic_get_push_setup shows how a sender pushes one.',
  'traffic_list_snapshots.format': 'packet format:',
  'traffic_list_snapshots.format_named': 'packet format ({title}):',
  'traffic_list_snapshots.fields': 'fields: {fields}',
  'traffic_list_snapshots.csv': 'CSV columns: {columns}',
  'traffic_list_snapshots.format_unavailable': 'packet format: unavailable',
  'traffic_get_snapshot.header': 'Snapshot {window}, {arrival}',
  'traffic_get_snapshot.id': 'id {id}',
  'traffic_get_snapshot.counts':
    'counts {unit} per {bucket} ({timezone}): {routes} routes, {rows} rows, {total} in total{entry}',
  'traffic_get_snapshot.entry': '; entry route {route}',
  'traffic_get_snapshot.source': 'source: {kind}',
  'traffic_get_snapshot.source_query': 'source: {kind} — {query}',
  'traffic_get_snapshot.quality': 'quality: {quality}',
  'traffic_get_snapshot.count': '{count}',
  'traffic_get_snapshot.count_first': '{count}, first {shown}',
  'traffic_get_snapshot.gaps': 'gaps ({counted}):',
  'traffic_get_snapshot.unusable': 'unusable ({counted}):',
  'traffic_get_snapshot.excluded': 'windows the sender excluded ({counted}):',
  'traffic_get_snapshot.session_profile':
    'session profile: navigation signal {signal}, {keys} route keys, {transitions} transitions, {next} next (left out below the threshold: {cut_transitions} and {cut_next})',
  'traffic_get_snapshot.routes': 'routes ({count}, by total):',
  'traffic_get_snapshot.routes_first': 'routes ({count}, by total, first {shown}):',
  'traffic_get_snapshot.route': '{points}{gaps}, min {min}, max {max}, total {sum}',
  'traffic_get_snapshot.points': { one: '{count} point', other: '{count} points' },
  'traffic_get_snapshot.gap_points': { one: '({count} gap)', other: '({count} gaps)' },
  'traffic_get_snapshot.values_more': '(+{count} more)',
  'traffic_get_snapshot.no_route': '(no route)',
  // traffic_delete
  'traffic_delete.card.title.snapshot': 'Delete traffic snapshot {name}',
  'traffic_delete.card.title.token': 'Revoke push token "{name}"',
  'traffic_delete.card.item.snapshot': 'the traffic snapshot {id} with its series',
  'traffic_delete.card.item.token': 'the push token {id}, which stops being accepted',
  'traffic_delete.card.snapshot_holds': 'window {window}, {rows} rows over {routes} routes',
  'traffic_delete.card.snapshot_sender': 'pushed by the token "{sender}"',
  'traffic_delete.card.snapshot_chosen':
    'it is the snapshot chosen for the runs of this workspace: the choice is dropped',
  'traffic_delete.card.token_used': 'made {created}, last used {used}',
  'traffic_delete.card.token_never_used': 'made {created}, never used',
  'traffic_delete.card.stays.snapshot':
    'stay: the push tokens, the runs, which are not checked for using it, and their results',
  'traffic_delete.card.stays.token': 'stay: the snapshots it pushed, and the other tokens',
  'traffic_delete.card.undo.snapshot': 'it is deleted for good; push the packet again',
  'traffic_delete.card.undo.token':
    'a revoked token is dead for good; make a new one for the sender',
  'traffic_delete.done.snapshot': 'Traffic snapshot {name} deleted ({count}).',
  'traffic_delete.done.token': 'Push token "{name}" revoked ({count}).',
  'traffic_delete.stays.snapshot': 'The tokens and the runs stay. This cannot be undone.',
  'traffic_delete.stays.token': 'The snapshots it pushed stay. This cannot be undone.',
  'traffic_delete.already': 'Push token "{name}" is revoked already: nothing to do.',
  // traffic_import_snapshot
  'traffic_import_snapshot.card.title': 'Import traffic snapshot from {file}',
  'traffic_import_snapshot.card.file': 'File: {file} ({format}, {size} bytes)',
  'traffic_import_snapshot.card.save': 'Save: yes (stored as a snapshot of the project)',
  'traffic_import_snapshot.card.content': 'File content: {size} bytes, sha256 {sha}…',
  'traffic_import_snapshot.card.packet': 'Packet: {packet}',
  'traffic_import_snapshot.card.settings': 'Settings: {settings}',
  'traffic_import_snapshot.card.cost': 'uploads the file',
  'traffic_import_snapshot.card.undo': 'traffic_delete with kind=snapshot removes it',
  'traffic_import_snapshot.detail': '{start} → {end}, {bucket} s buckets, {unit}, {routes} routes.',
  'traffic_import_snapshot.quality': 'Quality: {buckets} buckets, {gaps} gaps, {resets} resets.',
  'traffic_import_snapshot.preview': 'Traffic file {file} is valid (nothing saved): {detail}',
  'traffic_import_snapshot.saved': 'Saved as snapshot {id}.',
  'traffic_import_snapshot.already': 'Already stored as snapshot {id} (same content), nothing new.',
  'traffic_import_snapshot.undo': 'To undo: traffic_delete with kind=snapshot and this snapshot.',
  'traffic_import_snapshot.questions':
    'LoadCraft reads {file} as {read_as} and needs answers first (nothing saved):',
  'traffic_import_snapshot.question.options': ' Options: {options}.',
  'traffic_import_snapshot.question.proposed': ' Proposed: {proposed}.',
  'traffic_import_snapshot.answer':
    'Ask the user, then call again with mapping: {"<field>": answer} for each question (missing: gap or zero; timezone: an IANA zone such as Europe/Warsaw; start: an ISO instant; bucket_seconds: whole seconds; time_key: one of the options).',
  'traffic_import_snapshot.gaps_problem':
    'The traffic snapshot has {gaps} gaps: the load of a run that replays it will have holes there.',
  'traffic_import_snapshot.where.near': 'the parser stopped near byte {offset}',
  'traffic_import_snapshot.where.syntax': 'the text is not valid JSON',
  'traffic_import_snapshot.where.shape': 'the top level is not an object',
  'error.traffic_invalid_file.message': 'File {file} is not a valid traffic packet: {where}.',
  'error.traffic_invalid_file.hint':
    'Nothing was sent. Fix the file: a JSON object in the packet format (traffic_list_snapshots with include format_sample shows it).',
  // traffic_create_token
  'traffic_create_token.card.title': 'Create a traffic push token',
  'traffic_create_token.card.name': 'Name: {name}',
  'traffic_create_token.card.file':
    'Secret written to: loadcraft/secrets/traffic-push-<id>.env (mode 0600, ignored by git)',
  'traffic_create_token.card.active': 'Active push tokens now: {count}',
  'traffic_create_token.card.undo': 'traffic_delete with kind "token" revokes it',
  'traffic_create_token.done':
    'Push token "{name}" created. Its secret is in {path}: give that file to the system that pushes traffic; it is shown nowhere else.',
  'traffic_create_token.revoke': 'To revoke it: traffic_delete with kind "token" and item_id {id}.',
  'traffic_create_token.revoked': 'The token that was just issued was revoked.',
  'traffic_create_token.not_revoked':
    'The token that was just issued could not be revoked: revoke it with traffic_delete (kind "token", item_id {id}).',
  'error.traffic_token_name_taken.message': 'An active push token is already named "{name}".',
  'error.traffic_token_name_taken.hint':
    'Nothing was created. Choose another name, or revoke the old token first (traffic_delete, kind "token").',
  'error.traffic_token_file_failed.message':
    'The token was issued but its secret could not be written to a file here ({reason}). {state}',
  'error.traffic_token_file_failed.hint':
    'The secret is shown nowhere else, so nothing is lost by the revoking. Fix the folder loadcraft/secrets (it must be a folder inside the project, not a link) and ask for a new token with a new card.',
  'error.traffic_token_no_secret.message': 'LoadCraft issued the token without a secret. {state}',
  'error.traffic_token_no_secret.hint':
    'Nothing was written. Try again; if it repeats, tell the user.',
  'error.traffic_token_changed.message':
    'The push tokens changed after the card was shown, so no token was created for "{name}".',
  'error.traffic_token_changed.hint':
    'Nothing was created. Call again for a card of the current state.',
} as const satisfies Readonly<Record<string, Entry>>;
