'use strict';

const { workerSessionOptions } = require('../../host/collaboration');
const { externalId, protocolModeFor } = require('../harness-meta');

function registerCollaborationRoutes(routes, proto) {
  routes.set('harnessmix/collaboration/agents', () => [...proto.runtime.adapters.values()].map(a => {
    let teamReady = true;
    try { workerSessionOptions(a.manifest.id, a.manifest.capabilities?.approvals === true); }
    catch { teamReady = false; }
    const ext = externalId(a.manifest.id);
    return {
      id: ext,
      name: a.manifest.name,
      available: !!proto.runtime.status[a.manifest.id]?.available,
      lead: a.manifest.capabilities?.collaborationTools === true,
      teamReady,
      maintenance: a.manifest.maintenance || 'active',
      protocolMode: a.manifest.acpProtocolMode || protocolModeFor(ext),
    };
  }));

  routes.set('harnessmix/collaboration/preferences', () => proto.runtime.collaboration.getPreferences());
  routes.set('harnessmix/collaboration/preferences/save', params => proto.runtime.collaboration.setPreferences(params));

  routes.set('harnessmix/collaboration/team-template/list', async params => {
    const cwd = typeof params?.threadId === 'string' ? proto.runtime.threads.find(t => t.id === params.threadId)?.cwd : undefined;
    return { templates: await proto.runtime.collaboration.listTeamTemplates(typeof cwd === 'string' ? cwd : undefined) };
  });
  routes.set('harnessmix/collaboration/team-template/save', params => proto.runtime.collaboration.saveTeamTemplate({
    ...params,
    members: (params.members ?? []).map(member => ({ ...member, agent: proto.normalizeAgentRef(member.agent) })),
  }));
  routes.set('harnessmix/collaboration/team-template/delete', params => proto.runtime.collaboration.deleteTeamTemplate(params.id));
  routes.set('harnessmix/collaboration/team-template/restore-builtins', () => proto.runtime.collaboration.restoreBuiltInTeamTemplates());

  // Team inspection & user actions (retained for full backward compatibility)
  routes.set('harnessmix/thread/team/inspect', params => proto.runtime.collaboration.inspectTeam(params.threadId, params.teamId));
  routes.set('harnessmix/thread/team/task/cancel', params => proto.runtime.collaboration.userAction(params.threadId, 'task/cancel', { teamId: params.teamId, taskId: params.taskId }));
  routes.set('harnessmix/thread/team/task/reassign', params => proto.runtime.collaboration.userAction(params.threadId, 'task/reassign', { teamId: params.teamId, taskId: params.taskId, memberId: params.memberId, ...(params.note ? { note: params.note } : {}) }));
  routes.set('harnessmix/thread/team/task/insert', params => proto.runtime.collaboration.userAction(params.threadId, 'task/insert', { teamId: params.teamId, title: params.title, description: params.description, memberId: params.memberId, dependsOn: params.dependsOn }));
  routes.set('harnessmix/thread/team/interrupt', params => proto.runtime.collaboration.userAction(params.threadId, 'interrupt', { teamId: params.teamId }));
  routes.set('harnessmix/thread/team/message/send', params => proto.runtime.collaboration.userAction(params.threadId, 'message/send', { teamId: params.teamId, to: params.to ?? '*', message: params.message, ...(params.kind ? { kind: params.kind } : {}) }));
  routes.set('harnessmix/thread/team/message/ack', params => proto.runtime.collaboration.userAction(params.threadId, 'message/ack', { teamId: params.teamId, ...(params.memberId ? { memberId: params.memberId } : {}) }));
  routes.set('harnessmix/thread/collaboration/continue', params => proto.runtime.collaboration.userAction(params.threadId, 'continue', { ...(params.taskId ? { taskId: params.taskId } : {}), ...(params.teamId ? { teamId: params.teamId } : {}) }));
  routes.set('harnessmix/thread/team/template/from-team', params => proto.runtime.collaboration.teamTemplateFromTeam(params.teamId, params));

  // Inline multi-topology delegation & live execution drawer RPCs
  routes.set('harnessmix/thread/delegations/inspect', params => {
    if (typeof proto.runtime.collaboration.inspectDelegations === 'function') {
      return proto.runtime.collaboration.inspectDelegations(params.threadId, params.batchId);
    }
    return { threadId: params.threadId || null, batches: [], runs: [] };
  });
  routes.set('harnessmix/thread/delegation/followup', params => {
    if (typeof proto.runtime.collaboration.followUpDelegation !== 'function') {
      throw new Error('Inline delegation follow-up is unavailable');
    }
    return proto.runtime.collaboration.followUpDelegation(params.threadId, params.runId, params.prompt);
  });
  routes.set('harnessmix/thread/delegation/control', params => {
    if (typeof proto.runtime.collaboration.controlDelegation !== 'function') {
      throw new Error('Inline delegation control is unavailable');
    }
    return proto.runtime.collaboration.controlDelegation(params.threadId, params.runId, params.action);
  });
}

module.exports = { registerCollaborationRoutes };
