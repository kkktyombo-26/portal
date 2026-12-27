'use client';

// Shows what a serialized grant (from the server) allows. Holds no rules.
const MODULE_NAMES = {
  washarika: ['Member records', 'Washarika'], ahadi_number: ['Pledge numbers', 'Namba za ahadi'],
  sadaka: ['Offerings', 'Sadaka'], huduma: ['Ministries', 'Huduma'], fedha: ['Finance', 'Fedha'],
  mali: ['Assets', 'Mali'], ardhi: ['Land and buildings', 'Ardhi na majengo'], miradi: ['Projects', 'Miradi'],
  mikataba: ['Contracts', 'Mikataba'], vitega_uchumi: ['Investments', 'Vitega uchumi'],
  vikao: ['Meetings', 'Vikao'], nyaraka: ['Documents', 'Nyaraka'], viongozi: ['Leaders', 'Viongozi'],
  usajili: ['Member registration', 'Usajili'], uwakili: ['Pledge clearances', 'Uwakili'],
  tehama: ['Users and system', 'Tehama'], uthibitisho: ['Phone verification', 'Uthibitisho'],
};
const LEVELS = {
  read: ['View only', 'Kuona tu'],
  write: ['View, add and edit', 'Kuona, kuongeza na kuhariri'],
  full: ['Full control, including delete', 'Mamlaka kamili, pamoja na kufuta'],
};
const ROWS = {
  all: ['whole parish', 'usharika wote'],
  group: ['own jumuiya', 'jumuiya yake'],
  own: ['own record only', 'rekodi yake tu'],
};

export default function RoleAccess({ grant, lang }) {
  const i = lang === 'sw' ? 1 : 0;
  if (!grant) return null;
  const { members, modules, scopes = {} } = grant;
  const rows = [
    [MODULE_NAMES.washarika[i], members.canRead
      ? `${LEVELS[members.access][i]} (${ROWS[members.scope][i]})`
      : (i ? 'Hakuna ruhusa' : 'No access')],
    ...Object.entries(modules)
      .filter(([m]) => m !== 'washarika')
      .map(([m, level]) => [
        MODULE_NAMES[m]?.[i] ?? m,
        LEVELS[level][i] + (scopes[m] ? ` (${ROWS[scopes[m]][i]})` : ''),
      ]),
  ];
  return (
    <dl className="text-xs" style={{ margin: '8px 0 0', display: 'grid', gridTemplateColumns: 'minmax(110px, max-content) 1fr', gap: '4px 16px' }}>
      {rows.map(([name, what]) => (
        <div key={name} style={{ display: 'contents' }}>
          <dt style={{ color: 'var(--text-tertiary)' }}>{name}</dt>
          <dd style={{ margin: 0, color: 'var(--text-primary)' }}>{what}</dd>
        </div>
      ))}
    </dl>
  );
}