// The real MealModel: Apple's on-device Foundation Models through @react-native-ai/apple, with
// lookupFood as a JavaScript tool (design 5.5). Always the on-device `system` model: the package
// can also send prompts to a model on Apple's servers, which this app never asks for, so meal
// text never leaves the phone (onDevice.test.ts fails if that model's id appears in the app). The
// package is loaded on first use, so a phone or build without it reads meals with the rule parser.
import type { AppleLanguageModel, AppleModelInfo, AppleToolDefinitionSet } from '@react-native-ai/apple'
import { INSTRUCTIONS, LOOKUP_DESCRIPTION, LOOKUP_SCHEMA, MEAL_SCHEMA, parseReaderJson, type MealModel } from './mealReader'

const ON_DEVICE = 'system' as const

type Provider = {
  languageModel: (options: { model: typeof ON_DEVICE; availableTools?: AppleToolDefinitionSet }) => AppleLanguageModel
  getModelInfo: (options: { model: typeof ON_DEVICE }) => Promise<AppleModelInfo>
}

let provider: Provider | null | undefined

const load = (): Provider | null => {
  if (provider === undefined) {
    try {
      provider = (require('@react-native-ai/apple') as { apple: Provider }).apple
    }
    catch {
      provider = null
    }
  }
  return provider
}

export const appleMealModel: MealModel = {
  available: async () => {
    const apple = load()
    if (!apple) return false
    try {
      return (await apple.getModelInfo({ model: ON_DEVICE })).availability === 'available'
    }
    catch {
      // Before iOS 26 the module answers UNSUPPORTED_OS.
      return false
    }
  },

  prepare: async () => {
    await load()?.languageModel({ model: ON_DEVICE }).prepare().catch(() => {})
  },

  read: async (text, lookupFood, signal) => {
    const apple = load()
    if (!apple) throw new Error('The on-device model is not in this build')
    // A fresh model and session per meal, so one meal cannot colour the next.
    const tools = { lookupFood: { description: LOOKUP_DESCRIPTION, inputSchema: LOOKUP_SCHEMA, execute: async (args: { name: string; grams: number }) => lookupFood(args) } }
    const model = apple.languageModel({ model: ON_DEVICE, availableTools: tools as unknown as AppleToolDefinitionSet })
    const result = await model.doGenerate({
      prompt: [
        { role: 'system', content: INSTRUCTIONS },
        { role: 'user', content: [{ type: 'text', text: `Meal: ${text}` }] },
      ],
      tools: [{ type: 'function', name: 'lookupFood', description: LOOKUP_DESCRIPTION, inputSchema: LOOKUP_SCHEMA as never }],
      responseFormat: { type: 'json', schema: MEAL_SCHEMA as never },
      temperature: 0,
      abortSignal: signal,
    })
    const answer = result.content.find((part) => part.type === 'text')
    return parseReaderJson(answer && 'text' in answer ? answer.text : undefined)
  },
}
