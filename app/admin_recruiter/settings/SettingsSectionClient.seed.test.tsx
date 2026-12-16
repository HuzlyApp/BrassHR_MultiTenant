// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
vi.mock("next/dynamic", () => ({ default: () => (props: { initialRoles?: Array<{label: string}> }) => <div>{props.initialRoles?.map(role => <span key={role.label}>{role.label}</span>)}</div> }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useModulePermission: () => ({ canView: true, canEdit: true, canDelete: true, loading: false }) }));
vi.mock("./BrandingSettingsPanel", () => ({ default: () => null }));
vi.mock("./CallSettingsPanel", () => ({ default: () => null }));
vi.mock("./TemplatesSettingsPanel", () => ({ default: () => null }));
import Client from "./SettingsSectionClient";
it("passes the verified role seed into the admin console", () => {
  render(<Client section="roles" initialRoles={[{roleKey:"custom",label:"Verified seed",description:"",isSystem:false,isAdmin:false,userCount:0,permissions:[]}]} />);
  expect(screen.getByText("Verified seed")).toBeInTheDocument();
});
