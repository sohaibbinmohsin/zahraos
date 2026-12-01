/** Drive name limit used by the editor and the noticeboard cards. */
export const DRIVE_NAME_MAX_LENGTH = 80;

export const VENUE_ONLINE_HINT =
  "Set the delivery format to online instead of typing it in the venue.";

export const PROFILE_REPEAT_HINT =
  "Youth Republic already collects this on the volunteer profile, so volunteers should not be asked twice.";

export type DriveDateField =
  | "applicationOpenAt"
  | "applicationDeadline"
  | "activityStartAt"
  | "activityEndAt";

export type DriveDates = Record<DriveDateField, string>;

const OPEN_AFTER_DEADLINE = "Applications open must be on or before the application deadline.";
const DEADLINE_BEFORE_OPEN = "Application deadline must be on or after the date applications open.";
const START_AFTER_END = "Drive start must be on or before the drive end date.";
const END_BEFORE_START = "Drive end must be on or after the drive start date.";
const DEADLINE_AFTER_END = "Application deadline must be on or before the drive end date.";
const END_BEFORE_DEADLINE = "Drive end must be on or after the application deadline.";

type DatePair = {
  earlier: DriveDateField;
  later: DriveDateField;
  messageOnEarlier: string;
  messageOnLater: string;
};

// `earlier` must be on or before `later` whenever both are set.
const DATE_PAIRS: DatePair[] = [
  {
    earlier: "applicationOpenAt",
    later: "applicationDeadline",
    messageOnEarlier: OPEN_AFTER_DEADLINE,
    messageOnLater: DEADLINE_BEFORE_OPEN,
  },
  {
    earlier: "activityStartAt",
    later: "activityEndAt",
    messageOnEarlier: START_AFTER_END,
    messageOnLater: END_BEFORE_START,
  },
  {
    earlier: "applicationDeadline",
    later: "activityEndAt",
    messageOnEarlier: DEADLINE_AFTER_END,
    messageOnLater: END_BEFORE_DEADLINE,
  },
];

/**
 * YYYY-MM-DD strings compare in calendar order. An empty end date drops every
 * rule that needs it. The message sits on the field the user just edited when
 * that field is part of the broken pair; otherwise it sits on the date that
 * is too late.
 */
export function driveDateOrderErrors(
  dates: DriveDates,
  editedField: DriveDateField | null,
): Partial<Record<DriveDateField, string>> {
  const messages: Partial<Record<DriveDateField, string[]>> = {};

  for (const pair of DATE_PAIRS) {
    const earlier = dates[pair.earlier];
    const later = dates[pair.later];
    if (!earlier || !later || earlier <= later) continue;

    const field =
      editedField === pair.earlier || editedField === pair.later ? editedField : pair.earlier;
    const message = field === pair.earlier ? pair.messageOnEarlier : pair.messageOnLater;
    (messages[field] ??= []).push(message);
  }

  const errors: Partial<Record<DriveDateField, string>> = {};
  for (const field of Object.keys(messages) as DriveDateField[]) {
    errors[field] = messages[field]!.join(" ");
  }
  return errors;
}

/** True only when the whole venue value is the word "online". */
export function venueTypedAsOnline(venue: string): boolean {
  return venue.trim().toLowerCase() === "online";
}

const SOMEONE_ELSES_CONTACT =
  /\b(emergency|guardian|parent|parents|father|mother|next of kin|reference|referee|nominee)\b/i;

const NOT_THE_VOLUNTEER =
  /\b(universit\w*|college|school|institution|organi[sz]ation|company|team|chapter|project|drive|degree|program|department|ngo)\b/i;

function isObviousEmailLabel(label: string): boolean {
  return /\be-?mail\b/i.test(label);
}

function isObviousPhoneLabel(label: string): boolean {
  return /\b(phones?|mobile|cell|whatsapp|telephone)\b/i.test(label) || /\bcontact number\b/i.test(label);
}

function isObviousNameLabel(label: string): boolean {
  return (
    /^(name|full name|your name|volunteer name|applicant name|first name|last name|given name|surname|preferred name)$/i.test(
      label,
    ) || /\b(full name|your name|volunteer name|applicant name|first name|last name)\b/i.test(label)
  );
}

/**
 * Youth Republic already stores the volunteer's own name, email, and phone.
 * Built-in email/phone questions and obvious labels for those three count.
 * A question about someone else (an emergency contact, a guardian) does not.
 */
export function questionRepeatsVolunteerProfile(field: { type: string; label: string }): boolean {
  const label = field.label.trim().replace(/\s+/g, " ");
  if (SOMEONE_ELSES_CONTACT.test(label)) return false;
  if (field.type === "email" || field.type === "phone") return true;
  if (NOT_THE_VOLUNTEER.test(label)) return false;
  return isObviousNameLabel(label) || isObviousEmailLabel(label) || isObviousPhoneLabel(label);
}
