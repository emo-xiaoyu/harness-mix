'use strict';

/**
 * Per-thread send/cancel concurrency guard & turn activity tracker.
 *
 * Keeps generation-scoped send tickets isolated across concurrent cancel/resend
 * races: cancelling releases the foreground send lock immediately while marking
 * the superseded ticket so its delayed pre-turn path settles quietly without
 * disturbing a newer turn.
 */
class ThreadExecutionGuard {
  constructor() {
    this.sending = new Set();
    this.sendTickets = new Map();
    this.cancelRequests = new Map();
    this.turnActivity = new Map();
    this.ticketSeq = 0;
  }

  isSending(threadId) {
    return this.sending.has(threadId);
  }

  acquire(threadId) {
    if (this.sending.has(threadId)) {
      throw new Error('任务正在执行，请先停止或等待完成');
    }
    const ticket = ++this.ticketSeq;
    this.sending.add(threadId);
    this.sendTickets.set(threadId, ticket);
    return ticket;
  }

  release(threadId, ticket) {
    if (this.sendTickets.get(threadId) === ticket) {
      this.sending.delete(threadId);
      this.sendTickets.delete(threadId);
    }
    const cancelled = this.cancelRequests.get(threadId);
    if (cancelled instanceof Set) {
      cancelled.delete(ticket);
      if (!cancelled.size) this.cancelRequests.delete(threadId);
    } else if (cancelled === ticket) {
      this.cancelRequests.delete(threadId);
    }
  }

  recordCancel(threadId) {
    if (this.sending.has(threadId)) {
      const ticket = this.sendTickets.get(threadId);
      if (ticket !== undefined) {
        let set = this.cancelRequests.get(threadId);
        if (!(set instanceof Set)) {
          set = new Set();
          this.cancelRequests.set(threadId, set);
        }
        set.add(ticket);
      }
    }
  }

  unlock(threadId) {
    this.sending.delete(threadId);
    this.sendTickets.delete(threadId);
  }

  consumePreTurnCancellation(threadId, ticket) {
    const cancelSet = this.cancelRequests.get(threadId);
    const cancelled = cancelSet instanceof Set ? cancelSet.delete(ticket) : cancelSet === ticket;
    if (cancelSet instanceof Set) {
      if (!cancelSet.size) this.cancelRequests.delete(threadId);
    } else if (cancelled) {
      this.cancelRequests.delete(threadId);
    }
    return cancelled;
  }

  touchActivity(threadId, timestamp = Date.now()) {
    this.turnActivity.set(threadId, timestamp);
  }

  lastActivity(threadId) {
    return this.turnActivity.get(threadId);
  }

  clearActivity(threadId) {
    this.turnActivity.delete(threadId);
  }

  forget(threadId) {
    this.turnActivity.delete(threadId);
    this.cancelRequests.delete(threadId);
  }
}

function raceWithTimeout(promise, timeoutMs) {
  let timer;
  return Promise.race([
    promise,
    new Promise(resolve => {
      timer = setTimeout(resolve, timeoutMs);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

module.exports = { ThreadExecutionGuard, raceWithTimeout };
