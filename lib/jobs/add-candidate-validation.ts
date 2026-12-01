import { normalizePhoneToE164 } from "@/lib/communication/phone";
import { isAcceptedResumeFileName, validateResumeUploadFile } from "@/lib/resume/validate-resume-upload";

const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;


export type AddCandidateFieldKey =
  | "consideredFor"
  | "name"
  | "email"
  | "phone"
  | "resume";

export type AddCandidateFieldErrors = Partial<Record<AddCandidateFieldKey, string>>;

export function isAcceptedResumeFile(file: File): boolean {
  return isAcceptedResumeFileName(file.name);
}

export function validateResumeFile(file: File): string | null {
  return validateResumeUploadFile(file);
}

export function validateAddCandidateField(
  field: AddCandidateFieldKey,
  value: {
    consideredFor?: string;
    name?: string;
    email?: string;
    phone?: string;
    resumeFile?: File | null;
  }
): string | null {
  switch (field) {
    case "consideredFor": {
      if (!String(value.consideredFor ?? "").trim()) {
        return "Select a job.";
      }
      return null;
    }
    case "name": {
      const name = String(value.name ?? "").trim();
      if (!name) return "Name is required.";
      if (name.length < 2) return "Enter at least 2 characters.";
      if (!/[a-zA-Z]/.test(name)) return "Enter a valid name.";
      return null;
    }
    case "email": {
      const email = String(value.email ?? "").trim();
      if (!email) return "Email address is required.";
      if (!EMAIL_RE.test(email) || !/\.(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/i.test(email)) return "Enter a valid email address.";
      return null;
    }
    case "phone": {
      const phone = String(value.phone ?? "").trim();
      if (!phone) return "Phone is required.";
      if (!/^\+?[\d()\s.-]+$/.test(phone) || !normalizePhoneToE164(phone)) {
        return "Enter a valid US phone number or international number with a + country code.";
      }
      return null;
    }
    case "resume": {
      const file = value.resumeFile;
      if (!file) return null;
      return validateResumeFile(file);
    }
    default:
      return null;
  }
}

export function validateAddCandidateForm(value: {
  consideredFor: string;
  name: string;
  email: string;
  phone: string;
  resumeFile: File | null;
}): AddCandidateFieldErrors {
  const fields: AddCandidateFieldKey[] = [
    "consideredFor",
    "name",
    "email",
    "phone",
    "resume",
  ];
  const errors: AddCandidateFieldErrors = {};

  for (const field of fields) {
    const message = validateAddCandidateField(field, value);
    if (message) errors[field] = message;
  }

  return errors;
}

export function hasAddCandidateFieldErrors(errors: AddCandidateFieldErrors): boolean {
  return Object.keys(errors).length > 0;
}
