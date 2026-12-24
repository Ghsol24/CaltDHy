import { createContext } from 'react';

/**
 * Trang Hũ đang chia hai cột hay không (JarsLayout đo). Dành cho phần trang trí chỉ có ở bố cục hai cột,
 * để điện thoại khỏi tạo ra rồi giấu đi.
 */
export const JarsSplitContext = createContext(false);
