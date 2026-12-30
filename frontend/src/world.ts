/** Clickable objects in the 3D-world room scene and where each one goes.
 *  x/y/w/h are percentages of the scene box, matching the SVG artwork. */
export type WorldTab =
  | 'home' | 'seating' | 'students' | 'fees' | 'attendance' | 'chat'
  | 'reports' | 'repairs' | 'ops' | 'studio' | 'settings';

export interface WorldHotspot {
  id: string;
  label: string;
  hint: string;
  tab: WorldTab;
  x: number; y: number; w: number; h: number;
  primary?: boolean;
}

export const WORLD_HOTSPOTS: WorldHotspot[] = [
  { id: 'deepuu', label: 'deepuu', hint: 'Chat with deepuu', tab: 'chat', x: 63, y: 34, w: 13, h: 34, primary: true },
  { id: 'laptop', label: 'Home', hint: 'Laptop — overview & stats', tab: 'home', x: 47, y: 44, w: 15, h: 24, primary: true },
  { id: 'left-desk', label: 'Seating', hint: 'Left desk — seating hall', tab: 'seating', x: 4, y: 52, w: 24, h: 36, primary: true },
  { id: 'bookshelf', label: 'Students', hint: 'Bookshelf — students', tab: 'students', x: 3, y: 8, w: 17, h: 42 },
  { id: 'fee-jar', label: 'Fees', hint: 'Fee jar — fees', tab: 'fees', x: 78, y: 46, w: 10, h: 22 },
  { id: 'calendar', label: 'Attendance', hint: 'Calendar — attendance', tab: 'attendance', x: 80, y: 10, w: 11, h: 24 },
  { id: 'papers', label: 'Reports', hint: 'Report papers — daily report', tab: 'reports', x: 34, y: 62, w: 13, h: 18 },
  { id: 'toolbox', label: 'Repairs', hint: 'Toolbox — repairs', tab: 'repairs', x: 86, y: 68, w: 12, h: 20 },
  { id: 'notice-board', label: 'Studio', hint: 'Notice board — studio & notices', tab: 'studio', x: 62, y: 8, w: 15, h: 24 },
  { id: 'door', label: 'Settings', hint: 'Door — settings', tab: 'settings', x: 91, y: 18, w: 8, h: 46 },
];
