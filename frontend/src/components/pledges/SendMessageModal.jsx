'use client';

import { useState, useEffect } from 'react';
import { userApi } from '../../lib/api';

function FieldInput({ label, value, onChange, type = 'text', placeholder, required, listId, hint, inputMode }) {
  return (
    <div className="form-group">
      <label className="form-label">
        {label}{required && <span style={{ color: 'var(--danger)' }}> *</span>}
      </label>
      <input
        type={type}
        value={value || ''}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        list={listId}
        inputMode={inputMode}
        className="input"
      />
      {hint && <p className="form-hint">{hint}</p>}
    </div>
  );
}

function Grid2({ children }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px 16px' }}>
      {children}
    </div>
  );
}

// ─── Send-message modal (BSS-KKKT-2026-046) ───────────────────────────────────
/**
 * Message the members who have been ticked.
 *
 * ⚠ TWO CALLS, AND THEY ARE NOT THE SAME BUTTON.
 *
 * Opening this calls previewMemberSms, which sends nothing: it returns every
 * recipient by name, which of them have no usable number, the exact text each
 * would receive, and the SMS parts the gateway will bill for the whole run.
 * Only the Send button calls sendMemberSms. This can reach three hundred
 * people in one press and not one of those messages can be recalled, so the
 * user sees the real list and the real cost first.
 *
 * ⚠ THE TEXT IS DIFFERENT FOR EVERY RECIPIENT.
 *
 * {jina} becomes each person's own first name, so a body sitting near 160
 * characters bills as one part for some readers and two for others. The total
 * shown is the server's sum over every recipient's own message, never
 * characters ÷ 160 × people.
 */
export default function SendMessageModal({ memberIds, onClose, onSent, lang, api = userApi, defaultTemplate = 'meeting' }) {
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState('');
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState(null);
  const [result,  setResult]  = useState(null);

  const [templateId, setTemplateId] = useState(defaultTemplate);
  const [fields,     setFields]     = useState({});
  const [body,       setBody]       = useState('');
  const [touched,    setTouched]    = useState(false);   // did the sender rewrite it?

  const sw = lang === 'sw';

  // Ask the server what it would send. Debounced, because every keystroke in
  // the template fields changes the body and we are not firing a request per
  // character at a route that can also send three hundred messages.
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const r = await api.previewMemberSms(memberIds, {
          templateId,
          fields,
          ...(touched ? { message: body } : {}),
        });
        if (cancelled) return;
        setPreview(r.data ?? null);
        if (!touched) setBody(r.data?.body ?? '');
        setError('');
      } catch (e) {
        if (!cancelled) setError(e?.message ?? (sw ? 'Imeshindwa kuandaa ujumbe.' : 'Could not prepare the message.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    const h = setTimeout(run, loading ? 0 : 350);
    return () => { cancelled = true; clearTimeout(h); };
  }, [memberIds, templateId, fields, touched, body]); // eslint-disable-line react-hooks/exhaustive-deps

  const tpl = preview?.templates?.find(t => t.id === templateId);

  const setField = (k) => (e) => {
    setTouched(false);                 // the template owns the text again
    setFields(f => ({ ...f, [k]: e.target.value }));
  };

  const billing  = preview?.billing;
  const reach    = preview?.reachable ?? [];
  const noPhone  = preview?.unreachable ?? [];
  const maxSeg   = preview?.limits?.max_segments ?? 4;
  const tooLong  = (billing?.longest ?? 0) > maxSeg;
  const canSend  = reach.length > 0 && body.trim() && !tooLong && !sending && !loading;

  const handleSend = async () => {
    setSending(true);
    setError('');
    try {
      const r = await api.sendMemberSms(memberIds, { templateId, fields, message: touched ? body : undefined });
      setResult(r.data ?? null);
    } catch (e) {
      setError(e?.message ?? (sw ? 'Ujumbe haukutumwa.' : 'The message was not sent.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640, maxHeight: '92vh' }}>

        <div className="modal-header">
          <div>
            <h2 className="modal-title">{sw ? 'Tuma ujumbe' : 'Send a message'}</h2>
            <p className="card-subtitle" style={{ marginTop: 2 }}>
              {sw ? `Washarika ${memberIds.length} wamechaguliwa` : `${memberIds.length} members selected`}
            </p>
          </div>
          <button onClick={onClose} className="btn btn-ghost btn-icon btn-sm">×</button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>

          {error && <div className="banner banner-danger"><span className="text-sm">{error}</span></div>}

          {/* ── After sending: what actually happened, per person ───────── */}
          {result ? (
            <>
              <div className="banner banner-success">
                <span className="text-sm">{result.message}</span>
              </div>
              {result.failed?.length > 0 && (
                <div>
                  <p className="form-label">{sw ? 'Hawakufikiwa' : 'Did not go through'}</p>
                  {result.failed.map(f => (
                    <p key={f.id} className="text-xs" style={{ color: 'var(--danger)', margin: '2px 0' }}>
                      {f.full_name} — {f.reason}
                    </p>
                  ))}
                </div>
              )}
              {result.unreachable?.length > 0 && (
                <div>
                  <p className="form-label">{sw ? 'Hawakutumiwa' : 'Not sent to'}</p>
                  <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                    {result.unreachable.map(u => u.full_name).join(', ')}
                  </p>
                </div>
              )}
            </>
          ) : loading ? (
            <div className="skeleton" style={{ height: 180, borderRadius: 10 }} />
          ) : (
            <>
              {/* ── Who it reaches ──────────────────────────────────────── */}
              <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-page)', border: '1px solid var(--border-subtle)' }}>
                <p className="text-sm" style={{ margin: 0, color: 'var(--text-primary)' }}>
                  <strong>{reach.length}</strong> {sw ? 'watapokea ujumbe' : 'will receive it'}
                  {noPhone.length > 0 && (
                    <span style={{ color: 'var(--danger)' }}>
                      {' · '}{noPhone.length} {sw ? 'hawatapokea' : 'will not receive it'}
                    </span>
                  )}
                </p>
                {/* Named, not counted. Somebody who ticked forty people and
                    reaches thirty-eight should be told which two. */}
                {noPhone.length > 0 && (
                  <p className="text-xs" style={{ margin: '4px 0 0', color: 'var(--text-tertiary)' }}>
                    {noPhone.map(u => `${u.full_name} (${u.reason})`).join(', ')}
                  </p>
                )}
                {preview?.missing?.length > 0 && (
                  <p className="text-xs" style={{ margin: '4px 0 0', color: 'var(--text-tertiary)' }}>
                    {sw ? 'Hawakupatikana: ' : 'Not found: '}{preview.missing.join(', ')}
                  </p>
                )}
              </div>

              {/* ── Template ────────────────────────────────────────────── */}
              <div className="form-group">
                <label className="form-label">{sw ? 'Aina ya ujumbe' : 'Message'}</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(preview?.templates ?? []).map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => { setTemplateId(t.id); setTouched(false); }}
                      className={`btn btn-sm ${templateId === t.id ? 'btn-primary' : 'btn-secondary'}`}
                    >
                      {sw ? t.label_sw : t.label_en}
                    </button>
                  ))}
                </div>
              </div>

              {/* ── The template's own fields ───────────────────────────── */}
              {(tpl?.fields ?? []).length > 0 && (
                <Grid2>
                  {tpl.fields.map(f => (
                    <FieldInput
                      key={f.key}
                      label={(sw ? f.label_sw : f.label_en) + (f.required ? '' : '')}
                      value={fields[f.key] ?? ''}
                      onChange={setField(f.key)}
                      placeholder={f.placeholder}
                      required={f.required}
                    />
                  ))}
                </Grid2>
              )}

              {/* ── The message ─────────────────────────────────────────── */}
              <div className="form-group">
                <label className="form-label">{sw ? 'Kitakachotumwa' : 'What will be sent'}</label>
                <textarea
                  className="textarea"
                  rows={6}
                  style={{ minHeight: 130, fontFamily: 'inherit', lineHeight: 1.5 }}
                  value={body}
                  readOnly={Boolean(preview?.personal)}
                  onChange={(e) => { setTouched(true); setBody(e.target.value); }}
                />
                <p className="form-hint" style={{ marginTop: 4 }}>
                  {preview?.personal
                    ? (sw ? 'Kila mtu anapata takwimu zake. Huu ni ujumbe wa mtu wa kwanza.' : 'Each person gets their own figures. This is the first person’s message.')
                    : sw
                    ? '{jina} inakuwa jina la kwanza la kila mtu.'
                    : '{jina} becomes each person’s own first name.'}
                </p>
              </div>

              {/* ── What it costs ───────────────────────────────────────── */}
              {billing && (
                <div style={{
                  padding: '10px 12px', borderRadius: 8,
                  background: tooLong ? 'var(--danger-bg, var(--surface-page))' : 'var(--surface-page)',
                  border: `1px solid ${tooLong ? 'var(--danger)' : 'var(--border-subtle)'}`,
                }}>
                  <p className="text-sm" style={{ margin: 0, color: tooLong ? 'var(--danger)' : 'var(--text-primary)' }}>
                    <strong>{billing.parts}</strong> {sw ? 'SMS kwa jumla' : 'SMS in total'}
                    {' · '}{billing.longest} {sw ? 'kwa kila mtu' : 'each'}
                    {' · '}{billing.recipients} {sw ? 'watu' : 'people'}
                  </p>
                  {billing.encoding === 'UCS-2' && (
                    <p className="text-xs" style={{ margin: '4px 0 0', color: 'var(--warning)' }}>
                      {sw ? 'Gharama imeongezeka kwa sababu ya ' : 'Costs more because of '}
                      <strong>{(billing.nonGsm ?? []).join(' ')}</strong>
                      {sw
                        ? ' — herufi moja nje ya alfabeti ya GSM hupunguza kikomo kutoka 160 hadi 70.'
                        : ' — one character outside the GSM alphabet drops the limit from 160 to 70.'}
                    </p>
                  )}
                  {tooLong && (
                    <p className="text-xs" style={{ margin: '4px 0 0', color: 'var(--danger)' }}>
                      {sw ? `Kikomo ni SMS ${maxSeg} kwa kila mtu.` : `The limit is ${maxSeg} SMS per person.`}
                    </p>
                  )}
                </div>
              )}

              {/* ── Exactly what one person gets ────────────────────────── */}
              {reach[0] && (
                <details>
                  <summary className="text-xs" style={{ cursor: 'pointer', color: 'var(--text-tertiary)' }}>
                    {sw ? `Jinsi ${reach[0].full_name} atakavyoupokea` : `How ${reach[0].full_name} receives it`}
                  </summary>
                  <pre style={{
                    margin: '6px 0 0', padding: '8px 10px', borderRadius: 8,
                    background: 'var(--surface-sunken)', whiteSpace: 'pre-wrap',
                    fontFamily: 'inherit', fontSize: '0.8125rem', color: 'var(--text-secondary)',
                  }}>{reach[0].text}</pre>
                </details>
              )}
            </>
          )}
        </div>

        <div className="modal-footer">
          {result ? (
            <button className="btn btn-primary" onClick={onSent}>{sw ? 'Imekamilika' : 'Done'}</button>
          ) : (
            <>
              <button className="btn btn-secondary" onClick={onClose} disabled={sending}>
                {sw ? 'Ghairi' : 'Cancel'}
              </button>
              <button className="btn btn-primary" onClick={handleSend} disabled={!canSend}>
                {sending
                  ? (sw ? 'Inatuma…' : 'Sending…')
                  : (sw ? `Tuma kwa ${reach.length}` : `Send to ${reach.length}`)}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}