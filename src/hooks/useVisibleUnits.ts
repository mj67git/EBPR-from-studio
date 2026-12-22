import { createContext, useContext } from 'react';
import { PRODUCTION_UNITS } from '../data/mockProducts';
import type { ProductionUnitInfo } from '../types/bpr';

/**
 * The production lines of the signed-in user's divisions (API, finished products), set by the app
 * from the role matrix: every list, filter and choice of lines shows these only. The server sends
 * the records of these lines only.
 */
export const VisibleUnitsContext = createContext<ProductionUnitInfo[]>(PRODUCTION_UNITS);

export const useVisibleUnits = () => useContext(VisibleUnitsContext);
