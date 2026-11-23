export interface PaControlNode {
  name: string;
  control: string;
  variant?: string;
  properties: Record<string, string>;
  children: PaControlNode[];
}

export interface PaScreen {
  name: string;
  sourceFile: string;
  group: 'app' | 'experiment';
  properties: Record<string, string>;
  children: PaControlNode[];
}

export interface PaAppProject {
  app: {
    sourceFile: string;
    formulas: string;
    onStart: string;
    startScreen: string;
    properties: Record<string, string>;
  };
  screens: PaScreen[];
  components: Record<string, PaControlNode>;
  loadedAt: string;
}

export interface ControlMetrics {
  width: number;
  height: number;
  x?: number;
  y?: number;
  visible?: boolean;
  text?: string;
  selected?: unknown;
  value?: unknown;
  allItems?: unknown[];
}

export interface NotifyEntry {
  id: number;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

export interface EvalDiagnostic {
  context: string;
  formula: string;
  error: string;
}
