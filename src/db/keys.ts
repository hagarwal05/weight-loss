/**
 * Range bounds for compound indexes such as `[userId+date]`. Dexie.minKey/maxKey are derived from
 * IDB globals at import time, which is fragile when the IDB implementation is swapped (tests), so
 * plain constants are used: every DayKey is 'YYYY-MM-DD' and sorts between these two strings, and
 * +/-Infinity are valid IndexedDB number keys.
 */
export const DAY_MIN = ''
export const DAY_MAX = '\uffff'
export const TIME_MIN = Number.NEGATIVE_INFINITY
export const TIME_MAX = Number.POSITIVE_INFINITY
