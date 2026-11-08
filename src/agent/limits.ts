import type { ExtractLimits } from '../extract/types';
import { DEFAULT_LIMITS, resolveLimits } from '../extract/limits';

export interface AgentLimits extends Pick<ExtractLimits, 'maxCharacters' | 'maxFileBytes' | 'timeoutMs'> {
    includeComments: boolean;
}

export const DEFAULT_AGENT_LIMITS: Readonly<AgentLimits> = Object.freeze({
    maxCharacters: DEFAULT_LIMITS.maxCharacters,
    maxFileBytes: DEFAULT_LIMITS.maxFileBytes,
    timeoutMs: DEFAULT_LIMITS.timeoutMs,
    includeComments: true,
});

/** Clamps limits to the extractor's ceilings. Invalid values fall back to the defaults. */
export function clampAgentLimits(partial: Partial<AgentLimits>): AgentLimits {
    const l = resolveLimits({ maxCharacters: partial.maxCharacters, maxFileBytes: partial.maxFileBytes, timeoutMs: partial.timeoutMs });
    return { maxCharacters: l.maxCharacters, maxFileBytes: l.maxFileBytes, timeoutMs: l.timeoutMs, includeComments: partial.includeComments ?? true };
}
