import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, UserPlus } from "lucide-react";
import {
  createStaff,
  errorMessage,
  listMembers,
  updateStaff,
  USERNAME_PATTERN,
  validatePassword,
  type MemberRow,
  type Role,
} from "./api";

const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Owner",
  MANAGER: "Manager",
  EMPLOYEE: "Staff",
};

export default function TeamStaff({
  businessId,
  businessName,
  currentRole,
}: {
  businessId: string;
  businessName: string;
  currentRole: "OWNER" | "MANAGER";
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"MANAGER" | "EMPLOYEE">("EMPLOYEE");
  const [formError, setFormError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [resetTarget, setResetTarget] = useState<MemberRow | null>(null);
  const [newPassword, setNewPassword] = useState("");

  const {
    data: members,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["members", businessId],
    queryFn: () => listMembers(businessId, 1, 100),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["members", businessId] });

  const createMutation = useMutation({
    mutationFn: () =>
      createStaff(businessId, {
        name: name.trim(),
        username: username.trim().toLowerCase(),
        password,
        role: currentRole === "OWNER" ? role : "EMPLOYEE",
      }),
    onSuccess: async (created) => {
      setName("");
      setUsername("");
      setPassword("");
      setRole("EMPLOYEE");
      setFormError("");
      setStatusMessage(
        `Added ${created.name} (${ROLE_LABEL[created.role]}). Login username: ${created.loginId}.`,
      );
      await invalidate();
    },
    onError: (err) => {
      setStatusMessage("");
      setFormError(errorMessage(err));
    },
  });

  const updateMutation = useMutation({
    mutationFn: (vars: {
      userId: string;
      input: { isActive?: boolean; password?: string };
      notice: string;
    }) => updateStaff(businessId, vars.userId, vars.input),
    onSuccess: async (_res, vars) => {
      setActionError("");
      setStatusMessage(vars.notice);
      if (vars.input.password !== undefined) {
        setResetTarget(null);
        setNewPassword("");
      }
      await invalidate();
    },
    onError: (err) => {
      setStatusMessage("");
      setActionError(errorMessage(err));
    },
  });

  function canManage(targetRole: Role) {
    if (targetRole === "OWNER") return false;
    if (currentRole === "OWNER") return true;
    return targetRole === "EMPLOYEE";
  }

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError("");
    setStatusMessage("");
    const normalized = username.trim().toLowerCase();
    if (!USERNAME_PATTERN.test(normalized)) {
      return setFormError(
        "Username must be 3–32 characters using lowercase letters, numbers, dots, underscores, or hyphens (no @).",
      );
    }
    const pwError = validatePassword(password);
    if (pwError) return setFormError(pwError);
    createMutation.mutate();
  }

  function handleResetSubmit(e: FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setActionError("");
    setStatusMessage("");
    const pwError = validatePassword(newPassword);
    if (pwError) return setActionError(pwError);
    updateMutation.mutate({
      userId: resetTarget.user.id,
      input: { password: newPassword },
      notice: `Password reset for ${resetTarget.user.name}. They have been signed out and must use the new password.`,
    });
  }

  return (
    <div className="stack">
      <section aria-labelledby="add-staff-heading">
        <div className="row mb-3">
          <div>
            <h2 id="add-staff-heading">Add Team Account</h2>
            <small>
              {businessName} ·{" "}
              {currentRole === "OWNER"
                ? "Owners can add Managers or Staff."
                : "Managers can add Staff accounts."}
            </small>
          </div>
          <UserPlus size={20} aria-hidden />
        </div>
        <form className="staff-form" onSubmit={handleCreate}>
          <label className="field">
            <span>Full name</span>
            <input
              name="staffName"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ravi Kumar"
            />
          </label>
          <label className="field">
            <span>Username</span>
            <input
              name="staffUsername"
              type="text"
              required
              maxLength={32}
              autoComplete="off"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="ravi.cashier"
            />
          </label>
          <label className="field">
            <span>Password (12+ chars)</span>
            <input
              name="staffPassword"
              type="password"
              required
              minLength={12}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Temporary password"
            />
          </label>
          <label className="field">
            <span>Role</span>
            {currentRole === "OWNER" ? (
              <select
                aria-label="Account role"
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as "MANAGER" | "EMPLOYEE")
                }
              >
                <option value="EMPLOYEE">Staff (Employee)</option>
                <option value="MANAGER">Manager</option>
              </select>
            ) : (
              <input type="text" value="Staff (Employee)" readOnly aria-label="Account role" />
            )}
          </label>
          <div className="staff-form-actions">
            <button
              className="btn btn-primary"
              type="submit"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Adding…" : "Add account"}
            </button>
          </div>
        </form>
        {formError && (
          <p className="alert alert-error mt-3" role="alert">
            {formError}
          </p>
        )}
        {statusMessage && (
          <p className="alert alert-ok mt-3" role="status">
            {statusMessage}
          </p>
        )}
      </section>

      <section aria-labelledby="team-list-heading">
        <div className="row mb-3">
          <h2 id="team-list-heading">Team Members</h2>
          <small>Deactivating or resetting password signs the user out right away.</small>
        </div>
        {actionError && (
          <p className="alert alert-error mb-3" role="alert">
            {actionError}
          </p>
        )}
        {isLoading ? (
          <p>Loading team members…</p>
        ) : isError ? (
          <button
            className="btn btn-secondary"
            type="button"
            onClick={() => void refetch()}
          >
            Couldn’t load team members. Retry
          </button>
        ) : !members?.length ? (
          <p>No team members found.</p>
        ) : (
          <div className="overflow-auto" tabIndex={0}>
            <table aria-label="Team members">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Login</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => {
                  const editable = canManage(member.role);
                  const isResetting = resetTarget?.user.id === member.user.id;
                  return (
                    <tr key={member.user.id}>
                      <td>{member.user.name}</td>
                      <td>{member.user.loginId ?? member.user.email ?? "—"}</td>
                      <td>
                        <span className={`role-badge role-${member.role}`}>
                          {ROLE_LABEL[member.role]}
                        </span>
                      </td>
                      <td>
                        <span
                          className={
                            member.isActive ? "Paid" : "Credit"
                          }
                        >
                          {member.isActive ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td>
                        {editable ? (
                          <div className="table-actions">
                            <button
                              className="btn btn-secondary btn-sm"
                              type="button"
                              disabled={updateMutation.isPending}
                              onClick={() => {
                                setActionError("");
                                updateMutation.mutate({
                                  userId: member.user.id,
                                  input: { isActive: !member.isActive },
                                  notice: member.isActive
                                    ? `${member.user.name} is now inactive and signed out.`
                                    : `${member.user.name} is active again.`,
                                });
                              }}
                            >
                              {member.isActive ? "Deactivate" : "Activate"}
                            </button>
                            <button
                              className="btn btn-secondary btn-sm"
                              type="button"
                              onClick={() => {
                                setActionError("");
                                setNewPassword("");
                                setResetTarget(isResetting ? null : member);
                              }}
                            >
                              <KeyRound size={14} aria-hidden />
                              Reset password
                            </button>
                          </div>
                        ) : (
                          <small>
                            {member.role === "OWNER"
                              ? "Owner account"
                              : "Managed by Owner"}
                          </small>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {resetTarget && (
          <form className="reset-panel" onSubmit={handleResetSubmit}>
            <h3>Reset password for {resetTarget.user.name}</h3>
            <div className="reset-row">
              <label className="field">
                <span>New password (12+ chars)</span>
                <input
                  name="resetPassword"
                  type="password"
                  required
                  minLength={12}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password"
                />
              </label>
              <button
                className="btn btn-primary btn-sm"
                type="submit"
                disabled={updateMutation.isPending}
              >
                Save password
              </button>
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setNewPassword("");
                  setActionError("");
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
