// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
const state=vi.hoisted(() => ({ loading: true, canView: true, canEdit: true, canDelete: true }));
vi.mock("@/lib/admin/hooks/use-staff-module-access",()=>({useModulePermission:()=>state}));
vi.mock("next/dynamic",()=>({default:()=>function Panel(){return <div data-testid="active-settings-panel" />;}}));
import SettingsSectionClient from "./SettingsSectionClient";
afterEach(cleanup);
describe("settings section loading boundaries",()=>{
 it("does not mount a data-fetching panel until permissions resolve",()=>{
  state.loading=true;state.canView=true;
  render(<SettingsSectionClient section="branding" />);
  expect(screen.getByText("Loading section")).toBeInTheDocument();
  expect(screen.queryByTestId("active-settings-panel")).not.toBeInTheDocument();
 });
 it("mounts exactly one active panel",()=>{
  state.loading=false;state.canView=true;
  render(<SettingsSectionClient section="departments" />);
  expect(screen.getAllByTestId("active-settings-panel")).toHaveLength(1);
 });
 it("keeps denied sections unmounted",()=>{
  state.loading=false;state.canView=false;
  render(<SettingsSectionClient section="integrations" />);
  expect(screen.getByText(/do not have permission/i)).toBeInTheDocument();
  expect(screen.queryByTestId("active-settings-panel")).not.toBeInTheDocument();
 });
});
