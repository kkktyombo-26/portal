// lib/storiesApi.js
//
// The stories half of the content editor. Kept out of lib/api.js only to keep
// that file from growing further — it shares the same axios instance, so it
// shares the auth-token interceptor and the 401/403 session handling.
//
// Response shapes match controllers/storiesController.js:
//   list    → { success, stories: Story[], total, limit, offset }
//   single  → { success, story: Story }
//
// ⚠ list() hits /stories/manage, which requires pastor|elder and includes
//   drafts. publicList() hits /stories, which is public and published-only.
//   Do not swap them: the public route deliberately omits `content`.

import api from './api';

const qs = (params = {}) => {
  const str = new URLSearchParams(
    Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
    )
  ).toString();
  return str ? `?${str}` : '';
};

export const storiesApi = {
  /** GET /api/stories/manage — drafts included, with content. Editor list. */
  list: (params = {}) => api.get(`/stories/manage${qs(params)}`),

  /** GET /api/stories/manage/:id */
  getOne: (id) => api.get(`/stories/manage/${id}`),

  /** GET /api/stories — public feed, published only, no content. */
  publicList: (params = {}) => api.get(`/stories${qs(params)}`),

  /** GET /api/stories/:idOrSlug — public detail. */
  publicGet: (idOrSlug) => api.get(`/stories/${encodeURIComponent(idOrSlug)}`),

  /**
   * POST /api/stories
   * @param {{ title: string, excerpt?: string, content?: string,
   *           coverImage?: string, coverImageKey?: string, slug?: string,
   *           tags?: string[], published?: boolean }} data
   */
  create: (data) => api.post('/stories', data),

  /**
   * PUT /api/stories/:id — partial; send only what changed.
   * Passing { published: false } is how you unpublish.
   */
  update: (id, data) => api.put(`/stories/${id}`, data),

  /** POST /api/stories/:id/publish — sets published_at on first publish. */
  publish: (id) => api.post(`/stories/${id}/publish`),

  /** DELETE /api/stories/:id — returns orphanedImageKey for cleanup. */
  delete: (id) => api.delete(`/stories/${id}`),
};

export default storiesApi;
