'use strict';

const AttendanceModel = require('../model/attendance.model');
const UserModel       = require('../model/user.model');
const { syncAttendanceToSnow } = require('./servicenow.service');
const {
    DEPT_CUTOFF_MINUTES,
    DEPT_MIN_HOURS_FULL_DAY,
    DEPT_MIN_HOURS_HALF_DAY,
    getShiftEndMs,
} = require('../config/shiftConfig');

function pktMinutes(ms) {
    return Math.floor(ms / 60000 + 5 * 60) % 1440;
}

function formatTime(tsMs) {
    return new Date(tsMs).toLocaleTimeString('en-US', {
        hour: '2-digit', minute: '2-digit', hour12: true,
        timeZone: 'Asia/Karachi',
    });
}

function parsePktToMs(dateStr, timeStr) {
    const [year, month, day] = dateStr.split('-').map(Number);
    const [hours, minutes]   = timeStr.split(':').map(Number);
    return Date.UTC(year, month - 1, day, hours - 5, minutes, 0, 0);
}

function determineStatus(clockInMs, actualClockOutMs, workedSec, department) {
    const dept       = department ?? 'ServiceNow';
    const cutoff     = DEPT_CUTOFF_MINUTES[dept] ?? DEPT_CUTOFF_MINUTES['ServiceNow'];
    const isLate     = pktMinutes(clockInMs) > cutoff;
    const shiftEndMs = getShiftEndMs(clockInMs, dept);
    const leftEarly  = actualClockOutMs < shiftEndMs;
    const minFullSec = (DEPT_MIN_HOURS_FULL_DAY[dept] ?? DEPT_MIN_HOURS_FULL_DAY['ServiceNow']) * 3600;
    const minHalfSec = (DEPT_MIN_HOURS_HALF_DAY[dept] ?? DEPT_MIN_HOURS_HALF_DAY['ServiceNow']) * 3600;
    if (workedSec >= minFullSec) return isLate ? 'Late' : 'Present';
    if (!leftEarly)              return isLate ? 'Late' : 'Present';
    if (workedSec >= minHalfSec) return 'Early Leave';
    return 'Half Day';
}

async function applyAttendanceCorrectionApproval(correction) {
    const empUser    = await UserModel.findById(correction.userId)
        .select('department firstName lastName userName email serviceNowSysId');
    const department = empUser?.department ?? 'ServiceNow';
    const empName    = empUser
        ? ((empUser.firstName && empUser.lastName)
            ? `${empUser.firstName} ${empUser.lastName}`
            : empUser.userName)
        : correction.employee;

    const clockInMs       = parsePktToMs(correction.date, correction.clockIn);
    let   clockOutMs      = parsePktToMs(correction.date, correction.clockOut);
    if (clockOutMs <= clockInMs) clockOutMs += 24 * 60 * 60 * 1000;   // overnight: clock-out is next calendar day
    const grossSec        = Math.max(0, Math.floor((clockOutMs - clockInMs) / 1000));

    const existingAtt         = await AttendanceModel.findOne({ userId: correction.userId, date: correction.date });
    const preservedBreakSec   = existingAtt?.accumulatedBreakSec ?? 0;
    const snowAttendanceSysId = existingAtt?.snowAttendanceSysId ?? null;

    let workedSec = grossSec - preservedBreakSec;
    if (workedSec < 0) {
        console.warn(
            `[CorrectionApproval] Break time (${preservedBreakSec}s) exceeds gross shift (${grossSec}s) ` +
            `for userId=${correction.userId} date=${correction.date} — clamping workedSec to 0`
        );
        workedSec = 0;
    }

    const workedHours       = parseFloat((workedSec / 3600).toFixed(2));
    const breakMinutes      = Math.round(preservedBreakSec / 60);
    const shiftDurationMins = Math.floor((clockOutMs - clockInMs) / 60000);
    const isLate            = pktMinutes(clockInMs) > (DEPT_CUTOFF_MINUTES[department] ?? DEPT_CUTOFF_MINUTES['ServiceNow']);
    const attStatus         = determineStatus(clockInMs, clockOutMs, workedSec, department);

    const updated = await AttendanceModel.findOneAndUpdate(
        { userId: correction.userId, date: correction.date },
        {
            $set: {
                clockIn:             formatTime(clockInMs),
                clockOut:            formatTime(clockOutMs),
                clockInMs,
                clockOutMs,
                workedSeconds:       workedSec,
                workedHours,
                shiftDurationMins,
                breakMinutes,
                activeBreakStartMs:  null,
                accumulatedBreakSec: preservedBreakSec,
                status:              attStatus,
                isLate,
                autoClockOut:        false,
            },
            $setOnInsert: {
                userId:      correction.userId,
                employee:    empName,
                department,
                date:        correction.date,
                locationType: 'office',
            },
        },
        { upsert: true, new: true }
    );

    syncAttendanceToSnow({
        snowSysId          : empUser?.serviceNowSysId ?? null,
        userEmail          : empUser?.email ?? correction.email,
        clockInMs,
        clockOutMs,
        date               : correction.date,
        locationType       : updated.locationType ?? 'office',
        status             : attStatus,
        department         : department ?? null,
        breakMinutes,
        shiftDurationMins,
        snowAttendanceSysId,
    }).then(sysId => {
        if (sysId && !snowAttendanceSysId) {
            AttendanceModel.findByIdAndUpdate(updated._id, { snowAttendanceSysId: sysId })
                .catch(err => console.error('[CorrectionApproval] snowAttendanceSysId save failed:', err.message));
        }
    }).catch(err => console.error('[CorrectionApproval] ServiceNow sync failed:', err.message));
}

module.exports = { applyAttendanceCorrectionApproval };
