const ACTIVE_COMPANY_KEY = 'bshar_active_company_id';

export function getStoredCompanyId() {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(ACTIVE_COMPANY_KEY) || null;
}

export function setStoredCompanyId(companyId) {
  if (typeof localStorage === 'undefined') return;
  if (companyId) {
    localStorage.setItem(ACTIVE_COMPANY_KEY, companyId);
  } else {
    localStorage.removeItem(ACTIVE_COMPANY_KEY);
  }
}
