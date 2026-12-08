import type {ReactNode} from "react";
import { createContext, useContext } from 'react'
export const TutorialContext = createContext(false)
export function useTutorial() { return useContext(TutorialContext) }
export function TutorialNote({children}:Readonly<{children:ReactNode}>){return useTutorial()?children:null;}
