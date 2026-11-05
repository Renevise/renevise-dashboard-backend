'use strict';

// Grace cutoff — clock-in AFTER this minute = Late
const DEPT_CUTOFF_MINUTES = {
    'ServiceNow':          18 * 60 + 45,  // 6:45 PM PKT
    'AI Content Creation': 17 * 60 + 45,  // 5:45 PM PKT
    'Digital Marketing':   17 * 60 + 45,
    'Web Development':     16 * 60 + 15,  // 4:15 PM PKT
    'App Development':     16 * 60 + 15,
};

// Shift start — minutes from PKT midnight
const DEPT_SHIFT_START_MINUTES = {
    'ServiceNow':          18 * 60 + 45,  // 6:45 PM
    'AI Content Creation': 17 * 60 + 30,  // 5:30 PM
    'Digital Marketing':   17 * 60 + 30,
    'Web Development':     16 * 60,       // 4:00 PM
    'App Development':     16 * 60,
};

// Shift duration in seconds
const DEPT_SHIFT_DURATION_SEC = {
    'ServiceNow':          7 * 3600 + 45 * 60,  // 7h 45m — ends 2:30 AM
    'AI Content Creation': 9 * 3600,             // ends 2:30 AM
    'Digital Marketing':   9 * 3600,
    'Web Development':     8 * 3600,             // ends midnight
    'App Development':     8 * 3600,
};

// Full-day worked-hours threshold (per department)
const DEPT_MIN_HOURS_FULL_DAY = {
    'ServiceNow':          7.75,
    'AI Content Creation': 8.0,
    'Digital Marketing':   8.0,
    'Web Development':     8.0,
    'App Development':     8.0,
};

// Half-day worked-hours threshold (per department) — exact half of shift duration
const DEPT_MIN_HOURS_HALF_DAY = {
    'ServiceNow':          3.875,
    'AI Content Creation': 4.5,
    'Digital Marketing':   4.5,
    'Web Development':     4.5,
    'App Development':     4.5,
};

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

/**
 * Returns the absolute epoch ms of the scheduled shift end
 * for the employee's clock-in calendar day (PKT).
 */
function getShiftEndMs(clockInMs, department) {
    const dept          = department ?? 'ServiceNow';
    const pktMidnightMs = Math.floor((clockInMs + PKT_OFFSET_MS) / 86400000) * 86400000 - PKT_OFFSET_MS;
    const startMin      = DEPT_SHIFT_START_MINUTES[dept] ?? DEPT_SHIFT_START_MINUTES['ServiceNow'];
    const durSec        = DEPT_SHIFT_DURATION_SEC[dept]  ?? DEPT_SHIFT_DURATION_SEC['ServiceNow'];
    return pktMidnightMs + startMin * 60000 + durSec * 1000;
}

module.exports = { DEPT_CUTOFF_MINUTES, DEPT_SHIFT_START_MINUTES, DEPT_SHIFT_DURATION_SEC, DEPT_MIN_HOURS_FULL_DAY, DEPT_MIN_HOURS_HALF_DAY, getShiftEndMs };
