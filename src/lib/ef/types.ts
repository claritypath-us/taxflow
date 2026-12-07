export interface Holding {
  yahoo_symbol: string;
  expected_return: number;
  ann_volatility: number;
  corr_vs_spy: number;
  months_of_data: number;
}

export interface HoldingsCache {
  holdings: Holding[];
}

export interface FrontierPoint {
  sigma: number;
  r: number;
  w: number[];
  sharpe: number;
}

export interface Portfolio {
  symbols: string[];
  weights: number[];
  expectedReturn: number;
  volatility: number;
  sharpe: number;
}

export interface ProjectionParams {
  initialAmount: number;
  monthlyContribution: number;
  horizonYears: number;
  mu: number;
  sigma: number;
  paths?: number;
}

export interface ProjectionSeries {
  months: number[];
  deterministic: number[];
  p10: number[];
  p50: number[];
  p90: number[];
}

export interface ProjectionResult extends ProjectionSeries {
  finalStats: {
    p10: number;
    p50: number;
    p90: number;
    expected: number;
    totalContributed: number;
  };
}

export interface ResolvedTickers {
  found: Holding[];
  missing: string[];
  duplicates: string[];
}
