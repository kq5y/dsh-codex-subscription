// These are the Responses API wire values, not model identifiers or grants.
export const CYBER_ACCESS_PROGRAM_FIELD = 'cyberAccessProgram'
export const DEFAULT_CYBER_ACCESS_PROGRAM = 'default'
export const CYBER_ACCESS_PROGRAMS = Object.freeze(['standard', 'daybreak_blue', 'daybreak_red'])

export const isExplicitCyberAccessProgram = value => CYBER_ACCESS_PROGRAMS.includes(value)
export const normalizeCyberAccessPreference = value => isExplicitCyberAccessProgram(value) ? value : DEFAULT_CYBER_ACCESS_PROGRAM

/** Only the authenticated model catalog may advertise an explicit selection. */
export function parseCyberAccessPrograms(value) {
  if (!Array.isArray(value?.cyber)) return undefined
  const unavailable = ['enrollment_required', 'unavailable_for_model'].includes(value.daybreak_availability)
  return CYBER_ACCESS_PROGRAMS.filter(program => value.cyber.includes(program) && (!unavailable || program === 'standard'))
}

/** Preserve the actual model slug and other access-program categories. */
export function withCyberAccessProgram(payload, program, allowed, modelId) {
  if (program === undefined || program === DEFAULT_CYBER_ACCESS_PROGRAM) return payload
  if (!isExplicitCyberAccessProgram(program) || !allowed?.includes(program) ||
    (payload.model !== undefined && payload.model !== modelId)) {
    throw new Error('The selected Cyber access program is unavailable for this account and model. Refresh the catalog or change the Daybreak setting.')
  }
  return { ...payload, access_programs: { ...payload.access_programs, cyber: program } }
}

const APP_SERVER = Object.freeze({ standard: 'standard', daybreak_blue: 'daybreakBlue', daybreak_red: 'daybreakRed' })
export const toAppServerCyberProgram = program => isExplicitCyberAccessProgram(program) ? APP_SERVER[program] : undefined
export const fromAppServerCyberProgram = program => CYBER_ACCESS_PROGRAMS.find(value => APP_SERVER[value] === program)
