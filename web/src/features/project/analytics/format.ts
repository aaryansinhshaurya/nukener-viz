const countFormat = new Intl.NumberFormat()
const percentFormat = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 })

export const count = (value: number) => countFormat.format(value)
export const percent = (value: number | null) => value === null ? '—' : percentFormat.format(value)
