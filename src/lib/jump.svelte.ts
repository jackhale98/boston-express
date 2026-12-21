// Something another page asked the office to open, then go to the office: a job (a car's waybill, say),
// or a station to open a branch at (from its timetable page), then go to the Office's screen for it.
export const jump = $state<{ job: string | null; branch: string | null }>({ job: null, branch: null });
