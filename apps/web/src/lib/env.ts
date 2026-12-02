const apiBaseUrl = import.meta.env.VITE_API_BASE_URL;
export const env = { apiBaseUrl: apiBaseUrl ?? '/api/v1' } as const;
/** The Registrar contact address, shown to students whose timetable is missing. Optional. */
export const registrarEmail = ((import.meta.env.VITE_REGISTRAR_EMAIL as string | undefined) ?? '').trim();
