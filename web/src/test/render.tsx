import type { ReactElement } from "react";
import { render as baseRender } from "@testing-library/react";
import { DialogProvider } from "../components/Dialogs";

/** Renders a component inside the app's dialog provider, as main.tsx does. */
export const render = (ui: ReactElement) => baseRender(<DialogProvider>{ui}</DialogProvider>);
