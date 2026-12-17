'use strict';

class ApiError extends Error {
  constructor(message, code = 'UNKNOWN_ERROR', status = 500) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

const api = {
  async request(method, path, body = null, { idempotencyKey = null } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== null) {
      headers['Content-Type'] = 'application/json';
    }
    if (method === 'POST' && idempotencyKey) {
      headers['Idempotency-Key'] = idempotencyKey;
    }

    const res = await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });

    let payload;
    try {
      payload = await res.json();
    } catch {
      throw new ApiError('Invalid server response.', 'INTERNAL_ERROR', res.status);
    }

    if (!res.ok || !payload.success) {
      const errObj = payload.error || {};
      throw new ApiError(
        errObj.message || `Request failed with status ${res.status}`,
        errObj.code || 'INTERNAL_ERROR',
        res.status
      );
    }

    return payload.data;
  },

  getBooks(q = '') {
    const query = q ? `?q=${encodeURIComponent(q)}` : '';
    return this.request('GET', `/books${query}`);
  },

  createBook(payload, idempotencyKey) {
    return this.request('POST', '/books', payload, { idempotencyKey });
  },

  updateBook(id, payload) {
    return this.request('PATCH', `/books/${encodeURIComponent(id)}`, payload);
  },

  deleteBook(id) {
    return this.request('DELETE', `/books/${encodeURIComponent(id)}`);
  },

  getIssues(date) {
    const query = date ? `?date=${encodeURIComponent(date)}` : '';
    return this.request('GET', `/issues${query}`);
  },

  getOverdue(date) {
    const query = date ? `?date=${encodeURIComponent(date)}` : '';
    return this.request('GET', `/issues/overdue${query}`);
  },

  createIssue(payload, idempotencyKey) {
    return this.request('POST', '/issues', payload, { idempotencyKey });
  },

  returnIssue(id, payload) {
    return this.request('PATCH', `/issues/${encodeURIComponent(id)}/return`, payload);
  },

  payFine(id, payload = {}) {
    return this.request('PATCH', `/issues/${encodeURIComponent(id)}/pay-fine`, payload);
  },

  getReservations() {
    return this.request('GET', '/reservations');
  },

  createReservation(payload, idempotencyKey) {
    return this.request('POST', '/reservations', payload, { idempotencyKey });
  },

  cancelReservation(id) {
    return this.request('DELETE', `/reservations/${encodeURIComponent(id)}`);
  },

  getLibraryReport(date) {
    const query = date ? `?date=${encodeURIComponent(date)}` : '';
    return this.request('GET', `/reports/library${query}`);
  },

  getStudents() {
    return this.request('GET', '/students');
  },

  getAuditLogs(recordId = '') {
    const query = recordId ? `?recordId=${encodeURIComponent(recordId)}` : '';
    return this.request('GET', `/auditlogs${query}`);
  },

  importLegacyData(payload, idempotencyKey) {
    return this.request('POST', '/import', payload, { idempotencyKey });
  },
};
