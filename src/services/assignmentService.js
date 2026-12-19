import User from '../models/User.js';
import Lead from '../models/Lead.js';
import AssignmentRule from '../models/AssignmentRule.js';

const ACTIVE_STATUSES = ['new', 'contacted', 'qualified', 'site_visit', 'negotiation'];

/** Active agents that are allowed to receive auto-assigned leads. */
const getEligibleAgents = async (settings) => {
  const query = { isActive: true, role: { $in: ['agent', 'manager'] } };
  if (settings.eligibleAgents?.length) query._id = { $in: settings.eligibleAgents };

  const agents = await User.find(query).select('_id name email role').sort('_id');
  if (!agents.length) return [];

  // Respect the per-agent cap on open leads, if one is set
  if (settings.maxActiveLeadsPerAgent > 0) {
    const counts = await Lead.aggregate([
      { $match: { assignedTo: { $in: agents.map((a) => a._id) }, status: { $in: ACTIVE_STATUSES } } },
      { $group: { _id: '$assignedTo', count: { $sum: 1 } } },
    ]);
    const countMap = Object.fromEntries(counts.map((c) => [String(c._id), c.count]));

    const withCapacity = agents.filter(
      (a) => (countMap[String(a._id)] || 0) < settings.maxActiveLeadsPerAgent
    );
    // If everyone is at capacity, fall back to the full list rather than dropping the lead
    return withCapacity.length ? withCapacity : agents;
  }

  return agents;
};

/** Agent holding the fewest open leads right now. */
const pickLeastLoaded = async (agents) => {
  const counts = await Lead.aggregate([
    { $match: { assignedTo: { $in: agents.map((a) => a._id) }, status: { $in: ACTIVE_STATUSES } } },
    { $group: { _id: '$assignedTo', count: { $sum: 1 } } },
  ]);
  const countMap = Object.fromEntries(counts.map((c) => [String(c._id), c.count]));

  return agents.reduce((best, agent) => {
    const load = countMap[String(agent._id)] || 0;
    const bestLoad = countMap[String(best._id)] || 0;
    return load < bestLoad ? agent : best;
  }, agents[0]);
};

/** Agent mapped to the lead's locality or city, if the rule covers it. */
const pickByLocality = (settings, agents, lead) => {
  const wanted = [
    ...(lead?.requirement?.preferredLocalities || []),
    lead?.requirement?.city,
  ]
    .filter(Boolean)
    .map((l) => l.toLowerCase().trim());

  if (!wanted.length) return null;

  const match = settings.localityMap?.find((m) =>
    m.locality && wanted.some((w) => w.includes(m.locality.toLowerCase().trim()) ||
                                     m.locality.toLowerCase().trim().includes(w))
  );
  if (!match?.agent) return null;

  return agents.find((a) => String(a._id) === String(match.agent)) || null;
};

/**
 * Decide which agent should get this lead.
 * Returns { agent, strategy } or { agent: null, reason } when nobody is picked.
 */
export const pickAgentForLead = async (lead) => {
  const settings = await AssignmentRule.getSettings();

  if (!settings.autoAssignEnabled || settings.strategy === 'manual_only') {
    return { agent: null, reason: 'Auto-assignment is turned off' };
  }

  const agents = await getEligibleAgents(settings);
  if (!agents.length) return { agent: null, reason: 'No eligible agents available' };

  if (settings.strategy === 'by_locality') {
    const localityAgent = pickByLocality(settings, agents, lead);
    if (localityAgent) return { agent: localityAgent, strategy: 'by_locality' };
    // No locality match -> fall through to least-loaded so the lead is never stranded
    return { agent: await pickLeastLoaded(agents), strategy: 'load_balanced_fallback' };
  }

  if (settings.strategy === 'load_balanced') {
    return { agent: await pickLeastLoaded(agents), strategy: 'load_balanced' };
  }

  // round_robin — advance the stored cursor atomically
  const nextIndex = (settings.lastAssignedIndex + 1) % agents.length;
  settings.lastAssignedIndex = nextIndex;
  await settings.save();

  return { agent: agents[nextIndex], strategy: 'round_robin' };
};

/**
 * Assign (or reassign) a lead to an agent and record it in the history.
 * `mode` is 'auto' | 'manual' | 'reassign'.
 */
export const assignLead = async (lead, agentId, { by, mode = 'manual', reason = '' } = {}) => {
  const isReassign = lead.assignedTo && String(lead.assignedTo) !== String(agentId);

  lead.assignedTo = agentId;
  lead.assignedAt = new Date();
  lead.assignmentMode = mode === 'reassign' ? 'manual' : mode;

  lead.assignmentHistory.push({
    agent: agentId,
    assignedBy: by || null,
    assignedAt: new Date(),
    mode: isReassign ? 'reassign' : mode,
    reason,
  });

  await lead.save();
  return lead;
};

/** Auto-assign every currently unassigned lead. Used by the bulk action. */
export const autoAssignUnassigned = async (by) => {
  const unassigned = await Lead.find({
    $or: [{ assignedTo: null }, { assignedTo: { $exists: false } }],
    status: { $nin: ['won', 'lost'] },
  });

  const results = [];
  for (const lead of unassigned) {
    const { agent, strategy, reason } = await pickAgentForLead(lead);
    if (!agent) {
      results.push({ lead: lead._id, name: lead.name, assigned: false, reason });
      continue;
    }
    await assignLead(lead, agent._id, { by, mode: 'auto', reason: `Auto (${strategy})` });
    results.push({ lead: lead._id, name: lead.name, assigned: true, agent: agent.name, strategy });
  }

  return results;
};
