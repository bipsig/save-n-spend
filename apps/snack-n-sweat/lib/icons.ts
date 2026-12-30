import { MaterialIcons } from '@expo/vector-icons'

type GlyphName = keyof typeof MaterialIcons.glyphMap

// Every glyph the app uses, named by meaning. A screen asks for `meal`, never for a Material name.
export const iconMap = {
  // Brand mark (Logomark, wake gate)
  logo: 'local-fire-department',

  // Tabs
  today: 'favorite',
  food: 'restaurant',
  progress: 'show-chart',
  more: 'more-horiz',

  // Actions
  add: 'add',
  remove: 'remove',
  close: 'close',
  back: 'chevron-left',
  chevronLeft: 'chevron-left',
  chevronRight: 'chevron-right',
  check: 'check',
  edit: 'edit',
  delete: 'delete-outline',
  search: 'search',
  eye: 'visibility',
  eyeOff: 'visibility-off',
  reorder: 'swap-vert',
  repeat: 'repeat',
  doneAll: 'done-all',
  download: 'file-download',
  upload: 'file-upload',
  pdf: 'picture-as-pdf',
  bell: 'notifications-none',

  // Things
  meal: 'restaurant',
  workout: 'fitness-center',
  weight: 'monitor-weight',
  water: 'water-drop',
  burned: 'local-fire-department',
  streak: 'whatshot',
  goals: 'flag',
  review: 'insert-chart',
  settings: 'settings',
  account: 'person-outline',
  privacy: 'shield',
  signOut: 'logout',
  info: 'info-outline',
  alert: 'error-outline',
  warning: 'warning',
  offline: 'cloud-off',
  phone: 'smartphone',
  mail: 'mail-outline',
  export: 'ios-share',
  lock: 'lock-outline',
  faceId: 'face',
  clock: 'schedule',
  globe: 'public',
  sparkles: 'auto-awesome',
  list: 'list',
  help: 'help-outline',
  tools: 'build',
  improved: 'trending-up',
  fixed: 'check-circle-outline',
  boxOn: 'check-box',
  boxOff: 'check-box-outline-blank',

  // Report a problem and Triage
  bug: 'bug-report',
  idea: 'lightbulb',
  chat: 'chat-bubble-outline',
  inbox: 'inbox',
  copy: 'content-copy',
  layers: 'layers',
  checkCircle: 'check-circle',
  circle: 'radio-button-unchecked',

  // Workout kinds
  walk: 'directions-walk',
  run: 'directions-run',
  cycle: 'directions-bike',
  yoga: 'self-improvement',
  swim: 'pool',
  sport: 'sports',
} as const satisfies Record<string, GlyphName>

export type IconName = keyof typeof iconMap
