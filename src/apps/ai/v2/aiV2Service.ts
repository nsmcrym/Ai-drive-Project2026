import { generateGeminiContent } from '../aiService';
import type { GeminiMessage } from '../aiService';

type SavedTurn = { prompt: string; responseText: string };

export function generateConversationAnswer(turns: SavedTurn[], prompt: string): Promise<string> {
    const contents = turns.flatMap<GeminiMessage>(turn => [
        { role: 'user', parts: [{ text: turn.prompt }] },
        { role: 'model', parts: [{ text: turn.responseText }] },
    ]);
    contents.push({ role: 'user', parts: [{ text: prompt }] });
    return generateGeminiContent(contents);
}
