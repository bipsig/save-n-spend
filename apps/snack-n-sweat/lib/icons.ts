import { MaterialIcons } from '@expo/vector-icons'

type GlyphName = keyof typeof MaterialIcons.glyphMap

// Every glyph the app uses, named by meaning. A screen asks for `meal`, never for a Material name.
export const iconMap = {
  // Tabs
  today: 'favorite',
  food: 'restaurant',
  progress: 'show-chart',
  more: 'more-horiz',

  // Actions
  add: 'add',
  close: 'close',
  back: 'chevron-left',
  chevronRight: 'chevron-right',
  check: 'check',
  edit: 'edit',
  delete: 'delete-outline',
  search: 'search',
  eye: 'visibility',
  eyeOff: 'visibility-off',

  // Things
  meal: 'restaurant',
  workout: 'fitness-center',
  weight: 'monitor-weight',
  water: 'water-drop',
  burned: 'local-fire-department',
  streak: 'local-fire-department',
  goals: 'flag',
  settings: 'settings',
  account: 'person-outline',
  privacy: 'shield',
  signOut: 'logout',
  info: 'info-outline',
  alert: 'error-outline',
  offline: 'cloud-off',
  phone: 'smartphone',
  mail: 'mail-outline',
  export: 'ios-share',
  lock: 'lock-outline',
  boxOn: 'check-box',
  boxOff: 'check-box-outline-blank',

  // Workout kinds
  walk: 'directions-walk',
  run: 'directions-run',
  cycle: 'directions-bike',
  yoga: 'self-improvement',
  swim: 'pool',
  sport: 'sports',
} as const satisfies Record<string, GlyphName>

export type IconName = keyof typeof iconMap
