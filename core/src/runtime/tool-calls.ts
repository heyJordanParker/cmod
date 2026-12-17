import type { ModSession } from '../harness.js'
import type { Router } from './router.js'

export type Agent = { agentId?: string; agentType?: string }

export type ToolCalls = {
  agentOf(toolUseId: string | undefined): Promise<Agent>
}

export const reservedKeys: readonly string[] = ['tool', 'tool_use_id', 'consent', 'agentId']

export function toolInputOf(envelope: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(envelope).filter(([key]) => !reservedKeys.includes(key)))
}

type AgentFields = { readonly agent_id?: string; readonly agent_type?: string }

export function toolCalls(claude: ModSession, router: Router): ToolCalls {
  let mainAgentType: string | undefined
  const agentIds = new Map<string, string>()
  const noteAgent = (e: AgentFields) => {
    if (e.agent_id === undefined) mainAgentType = e.agent_type
  }
  router.add('classic.SessionStart', (e, next) => {
    noteAgent(e)
    return next(e)
  })
  router.add('classic.UserPromptSubmit', (e, next) => {
    noteAgent(e)
    return next(e)
  })
  router.add('tool.call', async (e, next) => {
    if (e.agentId === undefined) return next(e)
    agentIds.set(e.tool_use_id, e.agentId)
    try {
      return await next(e)
    } finally {
      agentIds.delete(e.tool_use_id)
    }
  })
  return {
    async agentOf(toolUseId) {
      const agentId = toolUseId === undefined ? undefined : agentIds.get(toolUseId)
      const agentType = agentId === undefined ? mainAgentType : (await claude.agent.list()).find((agent) => agent.id === agentId)?.type
      return { ...(agentId === undefined ? {} : { agentId }), ...(agentType === undefined ? {} : { agentType }) }
    },
  }
}
