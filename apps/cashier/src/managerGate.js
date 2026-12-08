// Manager approval for sensitive actions (discount/void/refund) in this till session.
// Each approval is a single-use server token tied to the approving manager's identity:
// the action runs under the manager's name and the audit log records both sides.
let approval = null; // { token, name, role_label }
export const managerOk = () => approval;
export const grantManager = (a) => { approval = a && a.token ? a : null; };
export const approvalHeaders = () => approval ? { 'X-Manager-Approval': approval.token } : undefined;
export const clearManager = () => { approval = null; };
