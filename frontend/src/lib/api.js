import axios from 'axios';
import { SESSION_KEYS } from './auth';

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api',
  headers: { 'Content-Type': 'application/json' },
});

// Attach token from localStorage — read fresh on every request so tokens
// set after import time (OTP login, token refresh) are always picked up.
api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('church_token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * Error codes that mean "the session itself is stale" — re-authenticating
 * fixes them, so we clear and bounce to login.
 *
 * DEPARTMENT_MISSING is the BSS-KKKT-2026-003 case: role 'admin' is now
 * scoped to a department, and tokens issued before that migration carry no
 * `department`, so the server denies everything. It arrives as a 403, not a
 * 401 — the token is valid, it just no longer says enough. Without this the
 * user sees "Access denied" on every screen with nothing telling them that
 * signing in again is the fix.
 */
const STALE_SESSION_CODES = new Set(['DEPARTMENT_MISSING']);

function clearSession() {
  if (typeof window === 'undefined') return;
  // SESSION_KEYS, not a hand-written pair: this used to remove church_token
  // and church_user only, so the cached GRANT (church_access) survived a 401.
  // The next sign-in then restored a stale grant for one frame.
  for (const key of SESSION_KEYS) {
    try { localStorage.removeItem(key); } catch { /* nothing to do */ }
  }
  window.location.href = '/get-account';
}

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const status = err.response?.status;
    const code   = err.response?.data?.code || null;

    const message =
      err.response?.data?.message ||
      err.response?.data?.errors?.[0]?.message ||
      'Something went wrong';

    // 401 = token missing or expired.
    // ⚠️  Use /get-account, not /auth/login (that route doesn't exist).
    if (status === 401) {
      clearSession();
    }

    // A 403 is normally a real "you may not do this" and must NOT clear the
    // session — only the handful of codes above mean the session is the
    // problem.
    if (status === 403 && STALE_SESSION_CODES.has(code)) {
      clearSession();
    }

    // Carry status, code and the validation details onto the Error.
    //
    // The previous `new Error(message)` threw all of that away, so a caller
    // could not tell a 403 from a 404, and could not branch on the codes the
    // API returns — ACCOUNT_PENDING, OTP_WRONG, RATE_LIMITED, SMS_FAILED,
    // DEPARTMENT_MISSING. Screens were left string-matching the message,
    // which breaks as soon as wording changes or the message is in Swahili.
    const error = new Error(message);
    error.status   = status ?? null;
    error.code     = code;
    error.details  = err.response?.data?.errors ?? null;
    error.response = err.response ?? null;

    return Promise.reject(error);
  }
);

/**
 * What this copy of the file contains.
 *
 * ⚠ READ THIS WHEN A PAGE SAYS "<something>Api.<method> is not a function".
 *
 * That error means the page is newer than this file. It has happened three
 * times: pledgeApi (the pledges and dashboard screens), listPhotos /
 * listPayments / listDocuments (the project detail page), and
 * previewMemberSms (the members page). In every case the page was correct
 * and lib/api.js had not been replaced alongside it.
 *
 * To check which copy is deployed, in the browser console:
 *
 *     import('/lib/api.js').then(m => console.log(m.API_REVISION))
 *
 * or just look at this constant in the file on disk.
 */
export const API_REVISION = {
  ref: 'BSS-KKKT-2026-067',
  includes: [
    'BSS-KKKT-2026-030  pledgeApi moved in from lib/pledgeApi.js',
    'BSS-KKKT-2026-041  pledgeApi.previewMemberSms / sendMemberSms (pledge SMS)',
    'BSS-KKKT-2026-042  projectApi.list* renamed to match the controller',
    'BSS-KKKT-2026-046  userApi.previewMemberSms / sendMemberSms (member SMS)',
    'BSS-KKKT-2026-XXX  userApi.getRoleAccess / removeRole (leaders page)',
    'BSS-KKKT-2026-050  authApi.getPending / approveUser / rejectUser',
    'BSS-KKKT-2026-053  own pledges need no sadaka grant (notes below)',
    'BSS-KKKT-2026-067  requestPhoneOTP refuses a number not in the register',
  ],
};

export const authApi = {
  login:           (data) => api.post('/auth/login', data),
  register:        (data) => api.post('/auth/register', data),
  me:              ()     => api.get('/auth/me'),
  /**
   * Ask for a login/verification code by SMS.  { phone }
   *
   * Body: { phone, ahadi_number? }
   *
   * ⚠ A CALLER WHO RESOLVES TO NOBODY GETS NO CODE (BSS-KKKT-2026-067). The
   *   server sends no SMS at all in that case, instead of sending one and
   *   leaving the person waiting on a code that can never let them in.
   *
   *   `ahadi_number` is optional but worth asking for: it is what lets the
   *   server say WHICH fault it is rather than naming both. See the codes.
   *
   *   Every response here carries a bilingual `message` ready to show, so the
   *   simplest correct handling is to render err.response.data.message. Branch
   *   on `code` only when the screen wants to do something different per case:
   *
   *     ALREADY_VERIFIED       409  this phone has verified before, so no
   *                                 code is sent and the password is NOT
   *                                 rewritten. Send them to /auth/login with
   *                                 the password they were SMSed. Pass
   *                                 { purpose: 'reset' } to get past this, and
   *                                 ONLY from a deliberate "I forgot my
   *                                 password" press — see below.
   *     PHONE_NOT_IN_REGISTER  404  no ahadi number was given and the phone
   *                                 is unknown, so both faults below are still
   *                                 possible. Ask for the pledge number rather
   *                                 than retrying the same phone.
   *     PHONE_MISMATCH         409  the ahadi number is on file but not
   *                                 against this phone. ⚠ Show
   *                                 otp_mismatch_* and nothing more — the
   *                                 matched record may belong to a different
   *                                 parishioner, so never word this as "we
   *                                 have another number for you".
   *     NOT_IN_REGISTER        404  the ahadi number is on file nowhere; they
   *                                 must be added by the parish office first.
   *     ACCOUNT_PENDING        403  in the register, awaiting a leader's
   *                                 approval.
   *     RATE_LIMITED           429  3 requests for this phone in 10 minutes.
   *     SMS_FAILED             502  the gateway refused; retrying is sensible.
   *
   * ⚠ VERIFICATION HAPPENS ONCE (BSS-KKKT-2026-068). This endpoint is a
   *   first-time step, not a way to sign in, and a verified member is refused
   *   with ALREADY_VERIFIED. Two reasons:
   *
   *     • each send is a long, multi-segment SMS the parish pays for, when
   *       the member's password already works;
   *     • each send REWRITES that password. Before the refusal existed, a
   *       member asking for a second code destroyed the one they had saved.
   *
   *   `purpose: 'reset'` skips the refusal and is the forgotten-password
   *   path. ⚠ Send it ONLY from an explicit press, never from a retry or a
   *   resend: it replaces the member's password with a new one by SMS, so a
   *   default-on flag puts both faults above straight back.
   *
   *   /app/pata-akaunti is the screen that calls this, and /app/auth/login
   *   carries the note telling members their password came by SMS from
   *   KANISASMS. The bilingual copy is in lib/i18n.js as otp_help_*,
   *   otp_not_in_register_* and otp_account_pending_*.
   *
   * ⚠ TELLING "WRONG NUMBER ON FILE" APART FROM "NOT A MEMBER" NEEDS A SECOND
   *   IDENTIFIER, AND THIS ENDPOINT HAS NONE.
   *
   *   The parish asked for those two answers separately. They cannot be
   *   separated from a phone number: an absent number is absent either way.
   *   PHONE_NOT_IN_REGISTER therefore names both possibilities and sends the
   *   person to the parish office, which is the one place that resolves it.
   *
   *   What would separate them: accept an optional `ahadi_number` alongside
   *   `phone`. Every member has one, it is printed on their pledge card, and
   *   users.ahadi_number is UNIQUE — it is the parish's own identifier for a
   *   person, which no other field here is. Then:
   *
   *     ahadi found, phone matches   → send the OTP as now
   *     ahadi found, phone different → "the office has another number for
   *                                     you" — a member, wrong number
   *     ahadi not found              → "you are not in the register yet" — and
   *                                     this one can honestly say "register
   *                                     first"
   *
   *   Roughly what it takes: one optional field on the /auth/register form,
   *   one extra lookup and two new codes in requestPhoneOTP, and the matching
   *   i18n keys. The route validator also lives in server.js rather than
   *   routes/auth.js, so if it whitelists the body it needs the field adding
   *   there too. Not built — it changes what the form asks of people, which is
   *   the parish's call, not a tidy-up.
   */
  requestPhoneOTP: (data) => api.post('/auth/phone-login/request', data),

  /**
   * Submit the code.  { phone, otp }
   *
   * Two shapes of success, both 200:
   *   isRegistration: false  → { token, user }   normal login
   *   isRegistration: true   → { verifiedToken } carry it to authApi.register
   *
   * Failure codes, all with a bilingual `message`:
   *   OTP_INVALID        no unused, unexpired code for this phone
   *   OTP_WRONG          the digits did not match
   *   TOO_MANY_ATTEMPTS  five wrong tries; the code is now dead
   *   ACCOUNT_INACTIVE   the account was deactivated after the code was sent
   */
  verifyPhoneOTP:  (data) => api.post('/auth/phone-login/verify', data),
  adminCreate:     (data) => api.post('/auth/admin-create', data),
  adminBulkCreate: (data) => api.post('/auth/admin-bulk-create', data),

  // ── Member approval (BSS-KKKT-2026-050) ─────────────────────────────────
  //
  // ⚠ These exist so the pending-members page stops calling fetch() directly.
  //   It was building its own requests against
  //   `process.env.NEXT_PUBLIC_API_URL || ''`, which differs from this file's
  //   fallback of http://localhost:4000/api — so in any environment where
  //   that variable is unset, every other screen worked and that one asked
  //   the Next origin instead, got an HTML 404 and failed with "Unexpected
  //   token <". It also missed the response interceptor entirely: an expired
  //   token showed as "Hitilafu ya seva" instead of bouncing to sign-in.
  //
  // All three are usajili:write — admin:katibu and super_admin
  // (requireRegistryAdmin in middleware/permissions.js).

  /** GET /api/auth/pending → { success, users: [...] } */
  getPending:  ()        => api.get('/auth/pending'),

  /** PATCH /api/auth/approve/:id → { success, message } */
  approveUser: (id)      => api.patch(`/auth/approve/${id}`),

  /** PATCH /api/auth/reject/:id — reason is optional and trimmed server-side. */
  rejectUser:  (id, reason) =>
    api.patch(`/auth/reject/${id}`, reason ? { reason } : {}),

  /**
   * GET /api/auth/members
   *
   * All params are optional and combinable:
   * @param {Object} params
   * @param {string}  params.sortBy        — full_name | jumuiya | gender | marital_status |
   *                                         occupation | created_at | member_since | date_of_birth
   * @param {string}  params.order         — asc | desc
   * @param {string}  params.jumuiya       — exact jumuiya name
   * @param {number}  params.ministry      — ministry ID
   * @param {string}  params.gender        — Male | Female
   * @param {string}  params.marital_status
   * @param {string}  params.member_status — hai | amehamia | amefariki
   * @param {number}  params.group_id
   * @param {string}  params.search        — partial match on name / phone / ahadi_number / namba
   * @param {string}  params.role          — filter by role
   * @param {number}  params.page          — default 1
   * @param {number}  params.limit         — default 100, max 200
   *
   * The response is shaped by the caller's own grant, not by these params:
   *   • columns follow their field tier (full | leader | basic)
   *   • rows follow their row scope (all | group | own)
   * meta.access reports both, so render the table from that rather than
   * assuming every field is present. A group-scoped caller cannot widen
   * their scope with ?group_id= — it is ANDed with their own group.
   */
  getMembers: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
      )
    ).toString();
    return api.get(`/auth/members${qs ? `?${qs}` : ''}`);
  },
};

/** Largest page GET /api/auth/members will accept — enforced by the route
 *  validator (query('limit').isInt({ min: 1, max: 200 })) and again by the
 *  controller. Asking for more is a 400, not a bigger page. */
export const MEMBERS_PAGE_MAX = 200;

export const userApi = {
  getAll:   ()       => api.get('/users'),
  getOne:   (id)     => api.get(`/users/${id}`),
  update:   (id, d)  => api.put(`/users/${id}`, d),
  delete:   (id)     => api.delete(`/users/${id}`),
  getStats: ()       => api.get('/users/stats'),

    getStats: ()       => api.get('/users/stats'),

  // ── Leaders page: roles and permissions ─────────────────────────────────
  // Both are super_admin only; the server enforces it.

  /** GET /api/users/role-access → { success, data: { byUser, catalog } } */
  getRoleAccess: () => api.get('/users/role-access'),

  /** DELETE /api/users/:id/roles — removes one EXTRA role, not the main one. */
  removeRole: (id, role, department = null) =>
    api.delete(`/users/${id}/roles`, { data: { role, department } }),

  /**
   * ⚠ This sent `limit: 500`, which express-validator rejects outright — so
   * every call returned 400 "limit must be between 1 and 200" and the member
   * list came back empty. It is the same endpoint as authApi.getMembers,
   * whose own JSDoc already said max 200.
   *
   * Prefer authApi.getMembers for new code; this is kept so existing callers
   * keep working. For more than one page, iterate with `page`.
   */
  getMembers: (params = {}) => api.get('/auth/members', {
    params: {
      ...params,
      limit: Math.min(Number(params.limit) || MEMBERS_PAGE_MAX, MEMBERS_PAGE_MAX),
    },
  }),

  changePassword: (userId, data) =>
    api.put(`/users/${userId}/password`, data),

  // ── Messaging selected members (BSS-KKKT-2026-046) ──────────────────────

  /** The most people one send may reach. The server enforces it too. */
  SMS_MAX_RECIPIENTS: 300,

  /**
   * POST /api/users/sms — usajili:write.
   *
   * ⚠ CALL IT TWICE, ON PURPOSE.
   *
   * previewMemberSms sends nothing. It returns every recipient by name, which
   * of them have no usable number, the exact text each would receive, and the
   * SMS parts the gateway will bill for the whole run. Show that. Only when
   * the user accepts do you call sendMemberSms, which goes to as many as 300
   * people and cannot be undone.
   *
   * Never wire the two to the same button.
   *
   * ⚠ WHO MAY: super_admin, admin:katibu, admin:tehama — the people who
   * manage the register. NOT the pledge gate: these are parish notices, not
   * statements of a member's money. Gate the button on
   * access.can('usajili', 'write').
   *
   * ⚠ THE TEXT DIFFERS PER RECIPIENT. Each message is composed for its reader
   * ({jina} becomes their first name), so a body sitting near 160 characters
   * bills as one part for some people and two for others. `billing.parts` is
   * the sum over every recipient's own text, not one estimate multiplied —
   * quote that figure, not characters ÷ 160.
   *
   * @param {number[]} memberIds
   * @param {Object}   [opts]
   * @param {string}   [opts.templateId]  meeting | blank
   * @param {Object}   [opts.fields]      the template's own inputs
   * @param {string}   [opts.message]     the final body, when rewritten
   */
  previewMemberSms: (memberIds, { templateId, fields, message } = {}) =>
    api.post('/users/sms', {
      member_ids: memberIds,
      ...(templateId ? { template_id: templateId } : {}),
      ...(fields     ? { fields }                  : {}),
      ...(message    ? { message }                 : {}),
    }),

  /**
   * The second call. Returns per-recipient `sent` and `failed` lists plus the
   * batch id — partial success is normal and must be shown, not rounded up to
   * "message sent".
   */
  sendMemberSms: (memberIds, { templateId, fields, message }) =>
    api.post('/users/sms', {
      member_ids: memberIds,
      template_id: templateId,
      ...(fields  ? { fields }  : {}),
      ...(message ? { message } : {}),
      confirm: true,
    }),

  /** GET — recent sends, grouped by run, newest first. */
  listMemberSms: ({ limit = 20 } = {}) =>
    api.get('/users/sms', { params: { limit: Math.min(limit, 100) } }),
};

export const ministryApi = {
  getAll:               ()         => api.get('/ministries'),
  getMemberMinistries:  (userId)   => api.get(`/ministries/member/${userId}`),
  syncMemberMinistries: (userId, ministryIds) =>
    api.put(`/ministries/member/${userId}/sync`, { ministryIds }),
};

export const announcementApi = {
  getAll: ()     => api.get('/announcements'),
  create: (data) => api.post('/announcements', data),
  delete: (id)   => api.delete(`/announcements/${id}`),
  update: (id, data) => api.put(`/announcements/${id}`, data),
};

export const groupApi = {
  getAll: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null))
    ).toString();
    return api.get(`/groups${qs ? `?${qs}` : ''}`);
  },
  getById:         (id)       => api.get(`/groups/${id}`),
  create:          (data)     => api.post('/groups', data),
  update:          (id, data) => api.put(`/groups/${id}`, data),
  archive:         (id)       => api.put(`/groups/${id}/archive`),
  getMemberGroups: (userId)   => api.get(`/groups/member/${userId}`),
  syncMemberGroups:(userId, groupIds) => api.put(`/groups/member/${userId}/sync`, { groupIds }),
  delete:          (id)       => api.delete(`/groups/${id}`),
  getMembers: (id, params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null))
    ).toString();
    return api.get(`/groups/${id}/members${qs ? `?${qs}` : ''}`);
  },
  addMember:    (id, data)         => api.post(`/groups/${id}/members`, data),
  removeMember: (id, membershipId) => api.delete(`/groups/${id}/members/${membershipId}`),
};

export const eventApi = {
  getAll:  ()       => api.get('/events'),
  create:  (data)   => api.post('/events', data),
  update:  (id, d)  => api.put(`/events/${id}`, d),
  delete:  (id)     => api.delete(`/events/${id}`),
};

export const formTemplateApi = {
  getAll:  ()            => api.get('/form-templates'),
  getOne:  (id)          => api.get(`/form-templates/${id}`),
  create:  (payload)     => api.post('/form-templates', payload),
  update:  (id, payload) => api.put(`/form-templates/${id}`, payload),
  remove:  (id)          => api.delete(`/form-templates/${id}`),
};

export const committeeApi = {
  getAll:               ()            => api.get('/committees'),
  getMemberCommittees:  (userId)      => api.get(`/committees/member/${userId}`),
  syncMemberCommittees: (userId, ids) => api.put(`/committees/member/${userId}/sync`, { committeeIds: ids }),
};

export const siteContentApi = {
  getAll:     ()            => api.get('/site-content'),
  getOne:     (key)         => api.get(`/site-content/${key}`),
  getSection: (key)         => api.get(`/site-content/${key}`),

  /**
   * ⚠ THIS WAS MISSING, AND THE CONTENT EDITOR HAS BEEN CALLING IT.
   *
   * app/dashboard/content-editor/page.tsx line 593 calls
   * siteContentApi.updateSection(blockKey, value) in handleSave. It did not
   * exist, so every save threw a TypeError that the handler's bare catch
   * reported as "Save failed" — the editor looked like it was working and
   * the block was never written.
   *
   * The page's own header already said this was "Added to lib/api.js". It
   * was not. smoke/apicalls.js now checks every xxxApi.method() call in the
   * app against this file, which is what found it.
   *
   * Pairs with getSection above; `save` is the older spelling of the same
   * PUT and is kept so nothing written against it breaks.
   */
  updateSection: (key, value) => api.put(`/site-content/${key}`, value),

  save:       (key, value)  => api.put(`/site-content/${key}`, value),
  reset:      (key)         => api.delete(`/site-content/${key}`),
};

export const dependantApi = {
  getAll: (userId)              => api.get(`/users/${userId}/dependants`),
  add:    (userId, data)        => api.post(`/users/${userId}/dependants`, data),
  update: (userId, depId, data) => api.patch(`/users/${userId}/dependants/${depId}`, data),
  remove: (userId, depId)       => api.delete(`/users/${userId}/dependants/${depId}`),
};

// ─────────────────────────────────────────────────────────────────────────────
// Meetings & Resolutions (Vikao na Maazimio)
// Ref: BSS-KKKT-2026-006
// ─────────────────────────────────────────────────────────────────────────────

/** Shared query-string builder — strips empty/null/undefined values */
const qs = (params = {}) => {
  const str = new URLSearchParams(
    Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
    )
  ).toString();
  return str ? `?${str}` : '';
};

export const meetingApi = {

  // ── Meeting Types (catalogue) ─────────────────────────────────────────────

  /**
   * GET /api/meetings/types
   * @param {Object} params
   * @param {string} params.scope — church | group | both
   */
  getTypes: (params = {}) => api.get(`/meetings/types${qs(params)}`),

  // ── Meetings CRUD ─────────────────────────────────────────────────────────

  /**
   * GET /api/meetings
   * @param {Object} params
   * @param {number}  params.group_id  — filter to one group (omit = all accessible)
   * @param {string}  params.scope     — 'church' (group_id IS NULL) | 'group' (group_id NOT NULL)
   * @param {string}  params.status    — scheduled | held | cancelled | postponed
   * @param {string}  params.from      — YYYY-MM-DD  meeting_date range start
   * @param {string}  params.to        — YYYY-MM-DD  meeting_date range end
   * @param {1|'1'}   params.upcoming  — shortcut: status=scheduled AND date >= today
   */
  getAll: (params = {}) => api.get(`/meetings${qs(params)}`),

  /** GET /api/meetings/:id */
  getById: (id) => api.get(`/meetings/${id}`),

  /**
   * POST /api/meetings
   * @param {Object} data
   * @param {number|null} data.group_id          — null = church-level
   * @param {number}      data.meeting_type_id
   * @param {string}      data.title
   * @param {string}      data.meeting_date      — YYYY-MM-DD
   * @param {string}      [data.start_time]      — HH:MM
   * @param {string}      [data.end_time]        — HH:MM
   * @param {string}      [data.venue]
   * @param {number}      [data.convened_by_id]
   * @param {number}      [data.secretary_id]
   * @param {boolean}     [data.quorum_met]
   * @param {number}      [data.total_attendees]
   * @param {string}      [data.agenda]
   * @param {string}      [data.summary]
   * @param {string}      [data.status]          — default 'scheduled'
   * @param {string}      [data.cancellation_reason]
   */
  create: (data) => api.post('/meetings', data),

  /** PUT /api/meetings/:id */
  update: (id, data) => api.put(`/meetings/${id}`, data),

  /** DELETE /api/meetings/:id  — requires vikao:delete */
  delete: (id) => api.delete(`/meetings/${id}`),

  // ── Attendees ─────────────────────────────────────────────────────────────

  /** GET /api/meetings/:id/attendees */
  getAttendees: (id) => api.get(`/meetings/${id}/attendees`),

  /**
   * POST /api/meetings/:id/attendees
   * @param {number} id  — meeting id
   * @param {Object} data
   * @param {number} data.member_id
   * @param {string} [data.attendance_type]  — present | apology | absent  (default: present)
   * @param {string} [data.role_in_meeting]  — Mwenyekiti | Katibu | …
   * @param {string} [data.notes]
   */
  addAttendee: (id, data) => api.post(`/meetings/${id}/attendees`, data),

  /**
   * POST /api/meetings/:id/attendees/bulk
   * Replaces the entire attendee list atomically.
   * @param {number}   id
   * @param {Object[]} attendees  — [{ member_id, attendance_type?, role_in_meeting?, notes? }]
   */
  bulkSyncAttendees: (id, attendees) =>
    api.post(`/meetings/${id}/attendees/bulk`, { attendees }),

  /**
   * PUT /api/meetings/:id/attendees/:attendanceId
   * @param {number} id
   * @param {number} attendanceId
   * @param {Object} data  — { attendance_type?, role_in_meeting?, notes? }
   */
  updateAttendee: (id, attendanceId, data) =>
    api.put(`/meetings/${id}/attendees/${attendanceId}`, data),

  /** DELETE /api/meetings/:id/attendees/:attendanceId */
  removeAttendee: (id, attendanceId) =>
    api.delete(`/meetings/${id}/attendees/${attendanceId}`),

  // ── Resolutions (Maamuzi) ─────────────────────────────────────────────────

  /**
   * GET /api/meetings/:id/resolutions
   * @param {number} id
   * @param {Object} params
   * @param {string} params.status — pending | in_progress | completed | cancelled | deferred
   */
  getResolutions: (id, params = {}) =>
    api.get(`/meetings/${id}/resolutions${qs(params)}`),

  /**
   * POST /api/meetings/:id/resolutions
   * @param {number} id  — meeting id
   * @param {Object} data
   * @param {string}  data.description
   * @param {number}  [data.resolution_number]       — auto-incremented if omitted
   * @param {number}  [data.responsible_member_id]
   * @param {string}  [data.responsible_note]        — free-text if not a system user
   * @param {string}  [data.deadline]                — YYYY-MM-DD
   * @param {string}  [data.implementation_status]   — default 'pending'
   * @param {string}  [data.progress_notes]
   */
  addResolution: (id, data) => api.post(`/meetings/${id}/resolutions`, data),

  /**
   * PUT /api/meetings/:id/resolutions/:resolutionId
   * Same fields as addResolution. Also accepts completion_date.
   * Setting implementation_status='completed' auto-sets completion_date if not provided.
   */
  updateResolution: (id, resolutionId, data) =>
    api.put(`/meetings/${id}/resolutions/${resolutionId}`, data),

  /** DELETE /api/meetings/:id/resolutions/:resolutionId — requires vikao:delete */
  deleteResolution: (id, resolutionId) =>
    api.delete(`/meetings/${id}/resolutions/${resolutionId}`),

  // ── Documents (Minutes PDFs & attachments) ────────────────────────────────

  /** GET /api/meetings/:id/documents */
  getDocuments: (id) => api.get(`/meetings/${id}/documents`),

  /**
   * POST /api/meetings/:id/documents
   * Multipart upload — use FormData.
   * @param {number}   id
   * @param {FormData} formData  — fields: file (required), document_type?, title?
   *
   * @example
   *   const fd = new FormData();
   *   fd.append('file', fileObject);
   *   fd.append('document_type', 'minutes');
   *   fd.append('title', 'Kumbukumbu za Mkutano wa Kamati – Aprili 2026');
   *   meetingApi.uploadDocument(meetingId, fd);
   */
  uploadDocument: (id, formData) =>
    api.post(`/meetings/${id}/documents`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),

  /** DELETE /api/meetings/:id/documents/:documentId */
  deleteDocument: (id, documentId) =>
    api.delete(`/meetings/${id}/documents/${documentId}`),

  // ── Dashboard ─────────────────────────────────────────────────────────────

  /**
   * GET /api/meetings/dashboard/open-resolutions
   * Returns pending/in_progress resolutions tagged with urgency.
   * Powers the "Maazimio ambayo hayajakamilika" dashboard card.
   * @param {Object} params
   * @param {1|'1'}  params.overdue   — only resolutions past their deadline
   * @param {number} params.group_id  — scope to one group
   */
  getOpenResolutions: (params = {}) =>
    api.get(`/meetings/dashboard/open-resolutions${qs(params)}`),

  /**
   * GET /api/meetings/dashboard/upcoming
   * Next N scheduled meetings the user has access to.
   * @param {Object} params
   * @param {number} params.limit  — default 5, max 20
   */
  getUpcomingMeetings: (params = {}) =>
    api.get(`/meetings/dashboard/upcoming${qs(params)}`),

  // ── RSVP Workflow ─────────────────────────────────────────────────────────────

/**
 * GET /api/meetings/:id/rsvp-summary
 * Returns invite + RSVP breakdown for the detail page strip.
 */
getRsvpSummary: (id) => api.get(`/meetings/${id}/rsvp-summary`),

/**
 * POST /api/meetings/:id/send-invites
 * Manager sends WhatsApp attendance links to selected members.
 *
 * @param {number}   id
 * @param {Object}   data
 * @param {number[]} [data.member_ids]   — explicit list of user IDs
 * @param {string}   [data.scope]        — 'group' | 'church' | 'jumuiya'
 * @param {string}   [data.jumuiya_name] — required when scope = 'jumuiya'
 * @param {boolean}  [data.resend]       — re-send to already-invited members
 */
sendInvites: (id, data) => api.post(`/meetings/${id}/send-invites`, data),

/**
 * GET /api/meetings/:id/my-rsvp
 * Returns the logged-in member's current RSVP + meeting info.
 * Used to populate the /attend/[meetingId] page.
 */
getMyRsvp: (id) => api.get(`/meetings/${id}/my-rsvp`),

/**
 * POST /api/meetings/:id/rsvp
 * Authenticated member submits their RSVP.
 * @param {number} id
 * @param {string} response — 'rsvp_yes' | 'rsvp_apology' | 'rsvp_no'
 */
submitRsvp: (id, response) => api.post(`/meetings/${id}/rsvp`, { response }),

/**
 * PATCH /api/meetings/:id/attendees/:attendanceId/confirm
 * Manager confirms actual attendance for one member.
 * @param {number} id
 * @param {number} attendanceId
 * @param {string} attendance_type — 'present' | 'apology' | 'absent'
 */
confirmAttendee: (id, attendanceId, attendance_type) =>
  api.patch(`/meetings/${id}/attendees/${attendanceId}/confirm`, { attendance_type }),

/**
 * PATCH /api/meetings/:id/attendees/confirm-all
 * Bulk confirm: convert all rsvp_yes rows → present.
 */
confirmAll: (id) => api.patch(`/meetings/${id}/attendees/confirm-all`),
};

export const projectApi = {

  // ── Dashboard summary ─────────────────────────────────────────────────────

  getSummary: () => api.get('/projects/summary'),

  // ═══════════════════════════════════════════════════════════════════════════
  // §13 — PROJECTS
  // ═══════════════════════════════════════════════════════════════════════════

  getAll:   (params = {}) => api.get(`/projects${qs(params)}`),
  getById:  (id)          => api.get(`/projects/${id}`),
  create:   (data)        => api.post('/projects', data),
  update:   (id, data)    => api.patch(`/projects/${id}`, data),
  delete:   (id)          => api.delete(`/projects/${id}`),

  // ═══════════════════════════════════════════════════════════════════════════
  // §10 — CONTRACTS
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * ⚠ THESE ARE NAMED list*, AS THE CONTROLLER NAMES THEM.
   *
   * They were getContracts / getPayments / getPhotos / getDocuments here while
   * controllers/projectsController.js calls them listContracts, listPayments,
   * listPhotos and listDocuments — and the project detail page, written
   * against the controller, called list*. The result was
   * "E.F$.listPhotos is not a function" the moment anyone opened the Photos
   * tab. The get* spellings are kept below as aliases so nothing that already
   * uses them breaks.
   */
  listContracts:  (projectId)                       => api.get(`/projects/${projectId}/contracts`),
  getContract:    (projectId, contractId)           => api.get(`/projects/${projectId}/contracts/${contractId}`),
  createContract: (projectId, data)                 => api.post(`/projects/${projectId}/contracts`, data),
  updateContract: (projectId, contractId, data)     => api.patch(`/projects/${projectId}/contracts/${contractId}`, data),
  deleteContract: (projectId, contractId)           => api.delete(`/projects/${projectId}/contracts/${contractId}`),

  // ── Contract Variations ───────────────────────────────────────────────────

  listVariations:  (projectId, contractId)                    => api.get(`/projects/${projectId}/contracts/${contractId}/variations`),
  createVariation: (projectId, contractId, data)              => api.post(`/projects/${projectId}/contracts/${contractId}/variations`, data),
  updateVariation: (projectId, contractId, variationId, data) => api.patch(`/projects/${projectId}/contracts/${contractId}/variations/${variationId}`, data),

  // ═══════════════════════════════════════════════════════════════════════════
  // PAYMENTS
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Returns { success, payments, grand_total, meta:{ total, page, limit, pages } }.
   * grand_total is every payment on the project, NOT the page — do not sum
   * the rows on screen and call it the total.
   */
  listPayments:  (projectId, params = {}) => api.get(`/projects/${projectId}/payments${qs(params)}`),
  createPayment: (projectId, data)        => api.post(`/projects/${projectId}/payments`, data),
  updatePayment: (projectId, paymentId, data) => api.patch(`/projects/${projectId}/payments/${paymentId}`, data),
  deletePayment: (projectId, paymentId)       => api.delete(`/projects/${projectId}/payments/${paymentId}`),

  // ═══════════════════════════════════════════════════════════════════════════
  // DOCUMENTS
  // ═══════════════════════════════════════════════════════════════════════════

  /** Returns { success, documents } — no meta, so there is no pagination here. */
  listDocuments:  (projectId, params = {}) => api.get(`/projects/${projectId}/documents${qs(params)}`),
  addDocument:    (projectId, data)        => api.post(`/projects/${projectId}/documents`, data),
  deleteDocument: (projectId, documentId) => api.delete(`/projects/${projectId}/documents/${documentId}`),

  // ═══════════════════════════════════════════════════════════════════════════
  // PHOTOS
  // ═══════════════════════════════════════════════════════════════════════════

  /** Returns { success, photos, meta:{ total, page, limit, pages } }. */
  listPhotos:  (projectId, params = {}) => api.get(`/projects/${projectId}/photos${qs(params)}`),
  addPhoto:    (projectId, data)        => api.post(`/projects/${projectId}/photos`, data),
  updatePhoto: (projectId, photoId, data) => api.patch(`/projects/${projectId}/photos/${photoId}`, data),
  deletePhoto: (projectId, photoId)       => api.delete(`/projects/${projectId}/photos/${photoId}`),

  // ═══════════════════════════════════════════════════════════════════════════
  // §9 — LAND ASSETS
  // ═══════════════════════════════════════════════════════════════════════════

  listLandAssets: (params = {}) => api.get(`/projects/land-assets${qs(params)}`),
  getLandAsset:   (id)          => api.get(`/projects/land-assets/${id}`),
  createLandAsset:(data)        => api.post('/projects/land-assets', data),
  updateLandAsset:(id, data)    => api.patch(`/projects/land-assets/${id}`, data),

  // ── Land asset documents ──────────────────────────────────────────────────

  addLandAssetDocument:    (id, data)      => api.post(`/projects/land-assets/${id}/documents`, data),
  deleteLandAssetDocument: (id, docId)     => api.delete(`/projects/land-assets/${id}/documents/${docId}`),

  // ── Older spellings ─────────────────────────────────────────────────────
  // Kept so anything written against the get* names keeps working. Prefer the
  // list* names above: they match the controller, which is what a reader
  // checks when a call does not behave.
  getContracts:   (projectId)                 => api.get(`/projects/${projectId}/contracts`),
  getPayments:    (projectId, params = {})    => api.get(`/projects/${projectId}/payments${qs(params)}`),
  getDocuments:   (projectId, params = {})    => api.get(`/projects/${projectId}/documents${qs(params)}`),
  getPhotos:      (projectId, params = {})    => api.get(`/projects/${projectId}/photos${qs(params)}`),
  getLandAssets:  (params = {})               => api.get(`/projects/land-assets${qs(params)}`),
  getVariations:  (projectId, contractId)     => api.get(`/projects/${projectId}/contracts/${contractId}/variations`),
};

// ─────────────────────────────────────────────────────────────────────────────
// Sidebar badge counts
// ─────────────────────────────────────────────────────────────────────────────

export const dashboardApi = {
  /**
   * GET /api/dashboard/counts
   * Actionable counts for the sidebar badges. The server returns only the
   * keys the caller's grant entitles them to, so a member never receives
   * pendingMembers at all. Treat a missing key as "hide the badge" — do not
   * default it to 0, or every member sees an empty badge for a screen they
   * cannot open.
   *
   * @returns {Promise<{ data: { success: boolean, counts: {
   *   pendingMembers?: number,
   *   newAnnouncements?: number,
   *   upcomingEvents?: number,
   *   upcomingMeetings?: number,
   *   openResolutions?: number,
   *   overdueResolutions?: number,
   *   pendingPledgePayments?: number,
   *   pendingClearances?: number,
   * } } }>}
   *
   * ⚠ `pendingClearances` is consumed by the sidebar's "Authorise Clearances"
   * badge (BSS-KKKT-2026-004) and must be emitted ONLY to callers holding
   * uwakili:delete — i.e. admin:fedha and super_admin. If the counts
   * controller derives its keys from role names rather than the grant, this
   * key will either leak the queue size to the Treasurer or never appear at
   * all. The query is:
   *
   *   SELECT COUNT(*) FROM pledge_payments
   *    WHERE source = 'elder' AND status = 'pending_confirmation'
   */
  getCounts: () => api.get('/dashboard/counts'),
};

// ─────────────────────────────────────────────────────────────────────────────
// PLEDGES — campaigns, member pledges, payments  (BSS-KKKT-2026-030)
//
// Mounted at /api/pledges, the same router as the clearances, imports and
// commitments below. These used to live in a lib/pledgeApi.js of their own,
// which meant a SECOND axios instance with its own interceptors: a 401 caught
// there cleared the session by its own rules, and the status / code / details
// this file attaches to every Error were missing from any call made through
// it. One instance, one interceptor chain, one place to fix.
//
// Gate every one of these on `access`, never on a role name:
//   read a campaign, a pledge, a payment     → access.can('sadaka', 'read')
//   create or edit, record a payment         → access.can('sadaka', 'write')
//   approve, reject, remove                  → access.can('sadaka', 'delete')
// The server re-checks all of it. These notes exist so a screen does not
// offer a control the endpoint will refuse — which is exactly how the
// Campaigns and Pledges tabs ended up with no working buttons at all
// (BSS-KKKT-2026-026 / 029).
// ─────────────────────────────────────────────────────────────────────────────

export const pledgeApi = {

  // ── Catalogue ───────────────────────────────────────────────────────────

  /** GET /api/pledges/types — what may be pledged to. No permission check on
   *  the server: it carries no amounts and a member needs it to read a form. */
  getTypes: () => api.get('/pledges/types'),

  // ── Campaigns ───────────────────────────────────────────────────────────

  /**
   * GET /api/pledges/campaigns — ANY authenticated caller (BSS-KKKT-2026-053).
   *
   * The controller narrows the list rather than the caller doing it:
   *   sadaka:write  every campaign in scope, with the totals
   *   sadaka:read   church-wide active campaigns, with the totals
   *   no sadaka     church-wide active campaigns PLUS any campaign this
   *                 caller holds a pledge in, and NO totals at all
   *
   * ⚠ CHECK data.meta.financials BEFORE READING A TOTAL. For the eight keys
   * with no sadaka grant — Katibu, Katibu Msaidizi, Milki, Tehama, auditor,
   * Mzee wa Kanisa, Kiongozi wa Jumuiya, parish worker — subscriber_count,
   * total_pledged, total_paid, created_by_name and target_member_name are
   * ABSENT, not zero. A collection bar built without checking renders 0%
   * for them and looks like a parish that has collected nothing.
   *
   * This used to be gated sadaka:read and answered those eight with 403,
   * which is what broke /dashboard/my-pledges for them: they could not put a
   * campaign name against their own ahadi.
   *
   * ⚠ total_pledged is overstated: getCampaigns joins payments to pledges and
   * then sums mp.annual_amount, so a pledge is counted once per payment made
   * against it. subscriber_count escapes it (COUNT DISTINCT); total_paid is
   * right. Do not build a collection rate off total_pledged without reading
   * the note at the foot of app/dashboard/pledges/page.jsx first.
   */
  /**
   * ⚠ IT TAKES NO PARAMETERS. The route is mounted bare —
   *
   *     router.get('/campaigns', canReadSadaka, ctrl.getCampaigns)
   *
   * — with no query validators, and the controller reads nothing off
   * req.query: its WHERE clause is built from the caller's grant alone.
   * lib/pledgeApi.js took a `params` object and passed it through, so a caller
   * filtering by year got the whole list back with no sign the filter had been
   * ignored. Filter in the component, or add a validator and a WHERE clause to
   * the server first — do not pass params here expecting them to apply.
   */
  getCampaigns: () => api.get('/pledges/campaigns'),

  /** GET /api/pledges/campaigns/:id — sadaka:read. */
  getCampaign: (id) => api.get(`/pledges/campaigns/${id}`),

  /**
   * POST /api/pledges/campaigns — sadaka:write.
   *
   * ⚠ scope 'group' REQUIRES group_id and scope 'member' REQUIRES member_id;
   * without them the server answers 400, not a default. A group-scoped
   * caller may not create scope 'church' at all, and may only name their own
   * group. Send a scope you have the id for.
   *
   * @param {Object} data
   * @param {string} data.name
   * @param {number} data.pledge_type_id
   * @param {number} data.pledge_year
   * @param {'church'|'group'|'member'} [data.scope]  — default 'church'
   * @param {number} [data.group_id]   — required when scope is 'group'
   * @param {number} [data.member_id]  — required when scope is 'member'
   * @param {number} [data.target_amount]
   * @param {string} [data.start_date] — YYYY-MM-DD
   * @param {string} [data.end_date]   — YYYY-MM-DD
   * @param {string} [data.description]
   */
  createCampaign: (data) => api.post('/pledges/campaigns', data),

  /**
   * PUT /api/pledges/campaigns/:id — sadaka:write.
   *
   * ⚠ Writes name, description, start_date, end_date, target_amount and
   * is_active ONLY. scope, pledge_type_id and pledge_year are immutable once
   * a campaign exists and are silently ignored, so do not offer them for
   * editing on a screen — the user will change them and nothing will happen.
   */
  updateCampaign: (id, data) => api.put(`/pledges/campaigns/${id}`, data),

  /**
   * ⚠ THERE IS NO toggleCampaign, AND THERE NEVER WAS A ROUTE FOR ONE.
   *
   * lib/pledgeApi.js exported one:
   *
   *     toggleCampaign: (id) => api.patch(`/pledges/campaigns/${id}/toggle`)
   *
   * routes/pledgeRoutes.js mounts no such path. Everything under /campaigns is
   * '/campaigns', '/campaigns/:id' and '/campaigns/:id/members' — nothing
   * else — so every call it ever made answered 404. Nothing in the app calls
   * it, so it is dropped rather than carried over as a dead helper.
   *
   * To turn a campaign on or off, write the field:
   *
   *     pledgeApi.updateCampaign(id, { is_active: 0 })
   *
   * which is a real route, and is what deleteCampaign does internally anyway.
   */

  /**
   * DELETE /api/pledges/campaigns/:id — sadaka:delete.
   *
   * A SOFT delete: it sets is_active = 0 and leaves every pledge standing.
   * The response carries `affected_pledges`, the number of subscriptions the
   * deactivation touches — show it, because the campaign vanishing from the
   * default list is otherwise the only sign anything happened.
   */
  deleteCampaign: (id) => api.delete(`/pledges/campaigns/${id}`),

  // ── Member pledges ──────────────────────────────────────────────────────

  /**
   * GET /api/pledges/campaigns/:id/members — sadaka:WRITE, not read.
   *
   * Every pledge in one campaign, across members. This is a campaign's
   * subscriber list and NOT a way to find a member: someone who has not
   * subscribed does not appear, so a new campaign returns nothing. To pick a
   * member, search the register with authApi.getMembers.
   */
  getCampaignPledges: (campaignId) => api.get(`/pledges/campaigns/${campaignId}/members`),

  /** Older name for getCampaignPledges, kept so existing callers keep working. */
  getCampaignMembers: (campaignId) => api.get(`/pledges/campaigns/${campaignId}/members`),

  /**
   * POST /api/pledges/campaigns/:id/members — sadaka:read, write to add for
   * someone else.
   *
   * A manager passes member_id; a member pledging for themselves does not,
   * and the controller uses their own id whatever the body says. A member
   * may only self-pledge to a CHURCH-WIDE campaign, and their row lands as
   * 'pending'; a manager's lands 'active'.
   *
   * ⚠ One pledge per member per campaign, enforced with 409 and
   * `existing_pledge_id` in the body. That is the normal answer rather than
   * an exceptional one: migration 08 gave every numbered member a
   * PLACEHOLDER row in the standing campaigns, so for those the only way to
   * record a figure is updateMemberPledge on the row that is already there.
   * Handle the 409 by opening that pledge, not by showing a failure.
   *
   * ⚠ pledge_type is ignored — the campaign's own pledge_type_id is used.
   */
  addMemberPledge: (campaignId, data) =>
    api.post(`/pledges/campaigns/${campaignId}/members`, data),

  /**
   * GET /api/pledges/members/:userId
   *
   * Own row: any authenticated caller, no grant needed (BSS-KKKT-2026-053).
   * Anyone else's: sadaka:read, and then only within the caller's member
   * scope — a group-scoped key is held to its own jumuiya.
   *
   * So pass the signed-in user's own id freely; passing somebody else's is a
   * 403 for every key that is not a sadaka manager.
   */
  getMemberPledges: (userId) => api.get(`/pledges/members/${userId}`),

  /**
   * PUT /api/pledges/member-pledges/:pledgeId — sadaka:read, and the
   * controller decides field by field what this caller may write.
   *
   * Writing annual_amount clears is_placeholder, so a figure entered here is
   * a STATED pledge and the member's own commitment screen will no longer
   * offer to set it.
   *
   * ⚠ Refused with 409 STAGED_AWAITING_AUTHORISATION while the row carries a
   * staged_amount from an import. The message names the batch; show it,
   * because the user has to decide that batch before this edit can land.
   * `status` is sadaka:delete — approving or rejecting is not an edit.
   */
  updateMemberPledge: (pledgeId, data) =>
    api.put(`/pledges/member-pledges/${pledgeId}`, data),

  /** DELETE /api/pledges/member-pledges/:pledgeId — sadaka:delete. */
  deleteMemberPledge: (pledgeId) => api.delete(`/pledges/member-pledges/${pledgeId}`),

  // ── Payments (instalments) ──────────────────────────────────────────────

  /** GET /api/pledges/member-pledges/:pledgeId/payments — sadaka:read. */
  getPayments: (pledgeId) => api.get(`/pledges/member-pledges/${pledgeId}/payments`),

  /** POST /api/pledges/member-pledges/:pledgeId/payments — sadaka:write. */
  addPayment: (pledgeId, data) =>
    api.post(`/pledges/member-pledges/${pledgeId}/payments`, data),

  /**
   * PUT /api/pledges/payments/:paymentId — sadaka:write.
   *
   * ⚠ A payment whose source is 'elder' is a CLEARANCE and is not confirmed
   * here: updatePayment answers CLEARANCE_NOT_YOURS_TO_DECIDE to anyone who
   * does not hold uwakili:delete, which is admin:fedha alone. Those go
   * through clearanceApi.approve / .reject below.
   */
  updatePayment: (paymentId, data) => api.put(`/pledges/payments/${paymentId}`, data),

  /** DELETE /api/pledges/payments/:paymentId — sadaka:delete. */
  deletePayment: (paymentId) => api.delete(`/pledges/payments/${paymentId}`),

  /**
   * GET /api/pledges/payments/pending — sadaka:write.
   * Payments awaiting confirmation across every member.
   * @param {{ campaignId?: number, limit?: number }} opts  limit 1–200
   */
  getPendingPayments: ({ campaignId, limit = 50 } = {}) =>
    api.get('/pledges/payments/pending', {
      params: {
        ...(campaignId ? { campaign_id: campaignId } : {}),
        limit: Math.min(Math.max(Number(limit) || 50, 1), 200),
      },
    }),

  // ── Reporting ───────────────────────────────────────────────────────────

  /**
   * GET /api/pledges/report — sadaka:WRITE. It aggregates across members, so
   * it is manager-level despite being a GET; a member gets 403.
   * @param {{ year?: number, campaign_id?: number, group_id?: number,
   *           is_fulfilled?: 0|1|'0'|'1', scope?: 'church'|'group'|'member' }} params
   */
  // ── Messaging one member (BSS-KKKT-2026-041) ────────────────────────────

  /**
   * POST /api/pledges/members/:userId/sms — uwakili:DELETE, not sadaka.
   *
   * ⚠ CALL IT TWICE, ON PURPOSE.
   *
   * previewMemberSms sends nothing. It returns the templates this member's
   * own rows support, the exact text that would go, the number it would go
   * to, and what the gateway will bill for it. Show that. Only when the user
   * accepts do you call sendMemberSms, which sends and cannot be undone.
   *
   * Never wire the two to the same button. Same rule as
   * pledgeImportApi.notify, for the same reason, with one recipient instead
   * of a thousand.
   *
   * ⚠ WHO MAY: admin:fedha and super_admin (Mchungaji and Katibu). The
   * Treasurer and the Accountant hold sadaka:write and may edit every figure
   * a message would quote — they still may not send one. Gate the button on
   * access.can('uwakili', 'delete'), not on sadaka.
   *
   * @param {number} userId
   * @param {Object} [opts]
   * @param {string} [opts.templateId]  balance | statement | thanks | no_amount | blank
   * @param {string} [opts.message]     the final text, when the sender edited it
   * @param {number} [opts.campaignId]  narrow the message to one campaign
   * @param {number} [opts.year]        campaign year; server defaults to the current one
   */
  previewMemberSms: (userId, { templateId, message, campaignId, year } = {}) =>
    api.post(`/pledges/members/${userId}/sms`, {
      ...(templateId ? { template_id: templateId } : {}),
      ...(message    ? { message }                 : {}),
      ...(campaignId ? { campaign_id: campaignId } : {}),
      ...(year       ? { year }                    : {}),
    }),

  /**
   * The second call. `templateId` is required even when the text was
   * rewritten — it is recorded alongside the message so the audit trail says
   * what it started from.
   *
   * Refused with TOO_MANY_SEGMENTS above six parts, and the message names the
   * characters that forced it when a single curly quote has dropped the limit
   * from 160 to 70.
   */
  sendMemberSms: (userId, { templateId, message, campaignId, year }) =>
    api.post(`/pledges/members/${userId}/sms`, {
      template_id: templateId,
      message,
      ...(campaignId ? { campaign_id: campaignId } : {}),
      ...(year       ? { year }                    : {}),
      confirm: true,
    }),

  /** GET — what has already been sent to this member, newest first. */
  listMemberSms: (userId, { limit = 20 } = {}) =>
    api.get(`/pledges/members/${userId}/sms`, { params: { limit: Math.min(limit, 100) } }),

  /** Message ticked members of one campaign. Sends only with confirm: true. */
  bulkSms: (memberIds, data) => api.post('/pledges/sms', { member_ids: memberIds, ...data }),

  getReport: (params = {}) => api.get(`/pledges/report${qs(params)}`),
};

// ─────────────────────────────────────────────────────────────────────────────
// PLEDGE CLEARANCES (BSS-KKKT-2026-004)
//
// Elders record pledge payments; Fedha na Mipango authorises them. Kept as a
// separate object from pledgeApi above because the two halves answer to
// different grants — uwakili, not sadaka — and mixing them invites someone to
// reach for a sadaka helper on a clearance screen.
//
// Gate every one of these on `access`, not on role names:
//   lookup / submit  → access.can('uwakili', 'write')   (elders)
//   queue / decide   → access.can('uwakili', 'delete')  (admin:fedha only)
// ─────────────────────────────────────────────────────────────────────────────

/** Hard ceilings the server also enforces; mirrored so the UI can disable
 *  rather than let the user submit into a 400. */
export const CLEARANCE_SUBMIT_MAX = 100;
export const CLEARANCE_DECIDE_MAX = 500;

export const clearanceApi = {
  /**
   * GET /api/pledges/clearances/lookup
   *
   * ⚠ RETURNS NO PERSONAL DETAILS — by parish rule, an elder recording a
   * payment is not entitled to the member's name, phone, address or jumuiya.
   * Do not try to enrich this response from another endpoint to "improve" the
   * row; the omission is the requirement.
   *
   * A number outside the elder's own jumuiya returns the same 404 /
   * AHADI_NOT_FOUND as a number that does not exist, so the screen must not
   * distinguish them in its message either.
   *
   * @param {string} ahadiNumber
   * @returns {Promise<{ data: { success: boolean, data: {
   *   ahadi_number: string,
   *   pledges: Array<{
   *     pledge_id: number, campaign_id: number, campaign_name: string,
   *     pledge_type_name: string|null, pledge_year: number,
   *     balance_due: number, pending_amount: number, is_fulfilled: boolean,
   *   }>,
   * } } }>}
   */
  lookup: (ahadiNumber) =>
    api.get('/pledges/clearances/lookup', {
      params: { ahadi_number: String(ahadiNumber ?? '').trim() },
    }),

  /**
   * POST /api/pledges/clearances
   * Submits entries for authorisation. NOTHING is applied to a pledge here —
   * the rows land as pending_confirmation and count only once Fedha approves.
   *
   * Partial success is normal: the server returns a per-row `results` array
   * and skips what it cannot accept (out of scope, bad amount) rather than
   * failing the batch. Show the skips; do not treat a 201 as "all saved".
   *
   * @param {Array<{ pledge_id: number, amount: number, payment_date?: string,
   *   payment_method?: 'cash'|'bank_transfer'|'mobile_money'|'cheque',
   *   receipt_number?: string, notes?: string }>} entries
   */
  submit: (entries) =>
    api.post('/pledges/clearances', {
      entries: (entries ?? []).slice(0, CLEARANCE_SUBMIT_MAX),
    }),

  /** GET /api/pledges/clearances/mine — this elder's own submissions. */
  mine: ({ status, limit = 50 } = {}) =>
    api.get('/pledges/clearances/mine', {
      params: { ...(status ? { status } : {}), limit: Math.min(limit, 200) },
    }),

  /** GET /api/pledges/clearances/pending — the authorisation queue. */
  pending: ({ campaignId, recordedBy, limit = 100 } = {}) =>
    api.get('/pledges/clearances/pending', {
      params: {
        ...(campaignId ? { campaign_id: campaignId } : {}),
        ...(recordedBy ? { recorded_by: recordedBy } : {}),
        limit: Math.min(limit, CLEARANCE_DECIDE_MAX),
      },
    }),

  /**
   * PATCH /api/pledges/clearances/approve
   * Bulk or single — pass one id or fifty; the server takes an array either
   * way, so the UI needs no separate single-row endpoint.
   *
   * Ids already decided come back under `skipped` with a 409 if none remain
   * pending. That is the two-approvers-same-queue case, not an error to hide.
   */
  approve: (paymentIds) =>
    api.patch('/pledges/clearances/approve', {
      payment_ids: (paymentIds ?? []).slice(0, CLEARANCE_DECIDE_MAX),
    }),

  /** PATCH /api/pledges/clearances/reject */
  reject: (paymentIds, reason) =>
    api.patch('/pledges/clearances/reject', {
      payment_ids: (paymentIds ?? []).slice(0, CLEARANCE_DECIDE_MAX),
      ...(reason ? { reason: String(reason).slice(0, 255) } : {}),
    }),
};

// ─────────────────────────────────────────────────────────────────────────────
// PLEDGE IMPORTS (BSS-KKKT-2026-008)
//
// The spreadsheet is parsed in the browser; this posts the parsed rows. One
// call per campaign column, so a batch is always one campaign.
//
// ⚠ stage() NEVER creates a live pledge. Every row lands as 'pending' and
// counts for nothing until approve() is called by someone holding
// sadaka:delete. Do not present the result of stage() as "imported" — the
// wording the server returns says staged, and the screen should too.
// ─────────────────────────────────────────────────────────────────────────────

export const IMPORT_ROWS_MAX = 2000;

export const pledgeImportApi = {
  /**
   * GET /api/pledges/imports/template?year=
   * The columns this year's sheet should carry: ahadi number, then one per
   * active campaign. Build the spreadsheet header from this rather than
   * hard-coding Jengo / Uwakili / Mfuko wa Elimu / Maendeleo — next year's
   * campaigns will differ and the header should follow the database.
   */
  template: (year) =>
    api.get('/pledges/imports/template', { params: year ? { year } : {} }),

  /**
   * POST /api/pledges/imports
   * One row per member; `amounts` keyed by campaign id. A blank or zero cell
   * means the member did not pledge to that campaign and creates nothing.
   *
   * @param {number} pledgeYear
   * @param {Array<{ ahadi_number: string|number,
   *                 amounts: Record<string|number, number|''> }>} rows
   *
   * Partial success is normal: the server returns a per-row `results` array
   * and skips what it will not guess at — an unmatched pledge number, a
   * member who has left, a duplicate. A row may also be partly staged, with
   * one column accepted and another reported in `partial`. Show the skips;
   * a 201 does not mean every cell went in.
   */
  stage: (pledgeYear, rows) =>
    api.post('/pledges/imports', {
      pledge_year: pledgeYear,
      rows: (rows ?? []).slice(0, IMPORT_ROWS_MAX),
    }),

  /** GET /api/pledges/imports — batches, newest first. */
  listBatches: () => api.get('/pledges/imports'),

  /** GET /api/pledges/imports/:batch */
  getBatch: (batch, { status } = {}) =>
    api.get(`/pledges/imports/${encodeURIComponent(batch)}`, {
      params: status ? { status } : {},
    }),

  /**
   * PATCH /api/pledges/imports/:batch/approve
   * Omit pledgeIds to authorise the whole batch; pass them for a subset.
   * This is the call that makes the money count.
   *
   * acknowledge_flagged (BSS-KKKT-2026-009): a whole-batch approval is
   * REFUSED with code FLAGGED_ROWS while rows whose pledged, paid and balance
   * figures disagree are still pending. Resending with it set says the
   * authoriser has seen them and is approving them anyway. Deliberately not
   * a default: the refusal is the only thing standing between a bad row in
   * the register and an SMS quoting it to a member.
   */
  approve: (batch, pledgeIds, { acknowledge_flagged = false } = {}) =>
    api.patch(`/pledges/imports/${encodeURIComponent(batch)}/approve`, {
      ...(pledgeIds?.length ? { pledge_ids: pledgeIds } : {}),
      ...(acknowledge_flagged ? { acknowledge_flagged: true } : {}),
    }),

  /** PATCH /api/pledges/imports/:batch/reject */
  reject: (batch, pledgeIds, reason) =>
    api.patch(`/pledges/imports/${encodeURIComponent(batch)}/reject`, {
      ...(pledgeIds?.length ? { pledge_ids: pledgeIds } : {}),
      ...(reason ? { reason: String(reason).slice(0, 255) } : {}),
    }),

  /**
   * POST /api/pledges/imports/:batch/notify
   *
   * ⚠ CALL IT TWICE, ON PURPOSE.
   *
   * Without confirm it sends nothing and returns who WOULD be messaged, who
   * has no phone number, a sample message and the segment count NextSMS will
   * bill for. Show that to the user. Only when they accept do you call it
   * again with confirm = true.
   *
   * Up to a thousand SMS go out on that second call and none of them can be
   * recalled, so never wire the confirming call to the same button as the
   * preview.
   */
  notify: (batch, confirm = false) =>
    api.post(`/pledges/imports/${encodeURIComponent(batch)}/notify`,
      confirm ? { confirm: true } : {}),
};

/** Matches DEFAULT_LIMIT / MAX_LIMIT in verificationController.js. */
export const VERIFICATIONS_PAGE_DEFAULT = 100;
export const VERIFICATIONS_PAGE_MAX     = 1000;

export const verificationApi = {
  /**
   * GET /api/verifications — the phone-verification register.
   * Ref: BSS-KKKT-2026-017
   *
   * uthibitisho:read — admin:fedha, admin:katibu, super_admin only.
   *
   * ⚠ READ-ONLY, and that is a security property rather than a missing
   * feature. There is no resend-code call here because triggering an OTP
   * resets the member's password before anything is verified — see the
   * warning at the head of controllers/verificationController.js. Do not add
   * one to this object.
   *
   * WHICH FIELDS COME BACK depends on the caller's tier, resolved server-side:
   * admin:fedha and admin:katibu get the four the role spec allows them
   * (namba ya ahadi, jina, phone, mtaa/jumuiya); the Mchungaji gets the full
   * record. `data.fields` names the tier so the table can pick a layout. A
   * missing key IS the denial — never fill one in from another endpoint.
   *
   * @param {{ status?: 'all'|'verified'|'never', q?: string, jumuiya?: string,
   *           limit?: number, offset?: number }} opts
   * @returns {Promise<{ data: { success: boolean, data: {
   *   summary: { members: number, verified: number, never_verified: number,
   *              verified_today: number, verified_week: number },
   *   rows: Array<Record<string, unknown>>,
   *   total: number, limit: number, offset: number,
   *   status: string, fields: 'full'|'leader'|'basic'|'own',
   * } } }>}
   */
  list: ({ status = 'all', q = '', jumuiya = '', limit = VERIFICATIONS_PAGE_DEFAULT, offset = 0 } = {}) =>
    api.get('/verifications', {
      params: {
        status,
        ...(q       ? { q }       : {}),
        ...(jumuiya ? { jumuiya } : {}),
        limit: Math.min(limit, VERIFICATIONS_PAGE_MAX),
        offset,
      },
    }),

  /**
   * GET /api/verifications/incomplete — phones that passed OTP with no
   * account behind them: registrations that were begun and abandoned.
   *
   * Returns phone numbers and timings only. There is no member record to
   * show, so there is no name being withheld.
   */
  incomplete: ({ limit = 50 } = {}) =>
    api.get('/verifications/incomplete', { params: { limit: Math.min(limit, 50) } }),
};

/**
 * A member's own annual pledge commitments.
 * Ref: BSS-KKKT-2026-019
 *
 * Fedha na Mipango open the campaigns; the member commits an amount against
 * each. There is deliberately no member_id in either call — the server always
 * uses the caller — so these cannot be pointed at anyone else's record.
 *
 * ⚠ Order matters when saving alongside the profile: committing requires a
 * pledge number on the account, so userApi.update must RESOLVE before save()
 * is called. A member filling in their Namba ya Ahadi and their pledge amount
 * in the same visit would otherwise get NO_AHADI_NUMBER from a race.
 */
export const commitmentApi = {
  /** @param {number} year e.g. 2027 */
  list: (year) => api.get('/pledges/my-commitments', { params: { year } }),

  /**
   * @param {number} year
   * @param {Array<{campaign_id: number, annual_amount: number|string}>} commitments
   * Per-campaign outcomes come back in data.results; a locked entry does not
   * fail the others.
   */
  save: (year, commitments) => api.put('/pledges/my-commitments', { year, commitments }),
};

export const whatsappApi = {
  sendLive: (stream) => api.post('/whatsapp/send', { type: 'live', stream }),
  sendTest: ()       => api.post('/whatsapp/test'),
};

export default api;