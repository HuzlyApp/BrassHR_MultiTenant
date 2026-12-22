// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Node } from "@xyflow/react";
import { DEFAULT_STEP_SETTINGS, type WorkflowNodeData } from "./types";
vi.mock("./step-preview/StepPreviewPanel",()=>({default:()=> <div>Preview content</div>}));
vi.mock("@/app/components/onboarding/FirmaTemplateSelect",()=>({FirmaTemplateSelect:()=> <div>Signature picker mounted</div>}));
vi.mock("@/app/components/onboarding/EmailTemplateSelect",()=>({EmailTemplateSelect:()=> <div>Email picker mounted</div>}));
import StepsSettingsPanel from "./StepsSettingsPanel";
const node:Node<WorkflowNodeData>={id:"step-a",type:"step",position:{x:0,y:0},data:{stepId:"custom_question",label:"Test",icon:null,day:1,required:true,settings:{...DEFAULT_STEP_SETTINGS}}};
const props={node,workflowState:{nodes:[node],edges:[]},onUpdate:vi.fn()};
afterEach(cleanup);
it("unmounts template pickers when Preview is active",()=>{
 render(<StepsSettingsPanel {...props}/>);
 expect(screen.getByText("Email picker mounted")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("tab",{name:"Preview"}));
 expect(screen.getByText("Preview content")).toBeInTheDocument();
 expect(screen.queryByText("Email picker mounted")).not.toBeInTheDocument();
 expect(screen.queryByText("Signature picker mounted")).not.toBeInTheDocument();
});
it("does not mount hidden compact-drawer settings",()=>{
 render(<StepsSettingsPanel {...props} compactMode panelOpen={false}/>);
 expect(screen.queryByText("Email picker mounted")).not.toBeInTheDocument();
});
