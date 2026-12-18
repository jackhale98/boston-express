// A job another page asked the office to open (a car's waybill, say): set it, then go to the office.
export const jump = $state<{ job: string | null }>({ job: null });
