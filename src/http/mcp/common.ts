/**
 * What every MCP tool module shares: the tool shape, the result helpers, and
 * the per-call dependencies. Kept apart from server.ts so the booking and
 * settings tools can live in their own files without importing the router.
 */

import type { z } from 'zod'
import type { EnginePorts, Repositories } from '../../ports.js'
import type { SlotService } from '../../engine.js'
import type { TeamMember, User } from '../../core/domain/types.js'
import { canManageTeam, isManagingRole } from '../../core/domain/teams.js'
import type { API_SCOPE_READ, API_SCOPE_WRITE, ApiAuth } from '../api/rest.js'

export interface ToolDefinition {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  /** Hints, not enforcement — the scope check in server.ts is the enforcement. */
  annotations: {
    readOnlyHint: boolean
    destructiveHint?: boolean
    idempotentHint?: boolean
    openWorldHint: boolean
  }
  /** Which scope the caller must hold. */
  scope: typeof API_SCOPE_READ | typeof API_SCOPE_WRITE
  /**
   * Counted against the per-user settings-change limit
   * (`MCP_SETTINGS_USER_LIMIT`). Booking writes keep their own limit.
   */
  settingsWrite?: boolean
}

export interface ToolContent {
  type: 'text'
  text: string
}

export interface ToolResult {
  content: ToolContent[]
  isError?: boolean
}

export interface ToolDeps {
  ports: EnginePorts
  slots: SlotService
  auth: ApiAuth
}

/** A tool: its public definition, its argument schema, and what it does. */
export interface Tool {
  def: ToolDefinition
  schema: z.ZodTypeAny
  run(deps: ToolDeps, input: unknown): Promise<ToolResult>
}

/** Typed at the definition site, erased in the registry. */
export function defineTool<S extends z.ZodTypeAny>(t: {
  def: ToolDefinition
  schema: S
  run(deps: ToolDeps, input: z.infer<S>): Promise<ToolResult>
}): Tool {
  return t as Tool
}

export function text(value: unknown): ToolResult {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] }
}

/** A refusal the model should reason about, not a transport failure. */
export function toolError(message: string): ToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

/** Field errors keyed like the dashboard's, as one readable sentence. */
export function fieldErrors(prefix: string, errors: Record<string, string | undefined>): ToolResult {
  const detail = Object.entries(errors)
    .filter(([, message]) => message)
    .map(([field, message]) => `${field}: ${message}`)
    .join('; ')
  return toolError(`${prefix} — ${detail}`)
}

export function trimSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url
}

/** The user's own row on `teamId`, or null. */
export async function membershipOn(repos: Repositories, user: User, teamId: string): Promise<TeamMember | null> {
  return (await repos.teams.memberships(user.id)).find((m) => m.teamId === teamId) ?? null
}

/** `canManageTeam` for one team — the dashboard's `managesTeam`. */
export async function managesTeam(repos: Repositories, user: User, teamId: string): Promise<boolean> {
  return canManageTeam(user, await membershipOn(repos, user, teamId))
}

/** Teams the user manages through their own memberships (not the instance-admin reach). */
export async function managedTeamIds(repos: Repositories, user: User): Promise<string[]> {
  return (await repos.teams.memberships(user.id)).filter((m) => isManagingRole(m.role)).map((m) => m.teamId)
}
