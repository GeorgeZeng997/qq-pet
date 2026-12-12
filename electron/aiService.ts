import { isAllowedAiBaseUrl } from './security';
import { AIChatRequest, AIChatResponse, PetStats } from './types';

function describeActivity(activity: PetStats['activity'], label?: string): string {
  if (label) return label;
  const map: Record<PetStats['activity'], string> = {
    idle: 'chilling on the desktop',
    eating: 'munching on a tasty snack',
    bathing: 'taking a bubbly bath',
    working: 'working hard for coins',
    studying: 'studying hard to get smarter',
    sleeping: 'snoring away peacefully',
    playing: 'skateboarding around happily',
    pomodoro: 'focusing alongside you in Pomodoro mode',
  };
  return map[activity];
}

function buildFallbackReply(req: AIChatRequest): string {
  const { pet, userMessage, proactive } = req;
  const text = userMessage.toLowerCase();

  if (proactive) {
    if (pet.health < 60) {
      return `Achoo... I think I caught a tiny cold (Health ${Math.round(pet.health)}). Could I have some medicine? (;_;)`;
    }
    if (pet.hunger < 40) {
      return `My tummy is rumbling (Hunger ${Math.round(pet.hunger)}). Any snacks to spare? (;_;)`;
    }
    if (pet.cleanliness < 40) {
      return `Feeling a little sticky (Cleanliness ${Math.round(pet.cleanliness)}). Time for a bubble bath!`;
    }
    if (pet.mood < 45) {
      return `Getting a bit bored... Wanna play Fish Catcher in the Arcade? (｡•́︿•̀｡)`;
    }
    const hour = new Date().getHours();
    if (hour >= 23 || hour < 6) {
      return `It's getting late! Don't stay up too long—let's get some rest soon (｡-_-｡)zzZ`;
    }
    const idleLines = [
      `You've been working hard! Stretch a bit and grab some water (๑•̀ㅂ•́)و✧`,
      `Staring quietly... I have ${pet.coins} coins now! Maybe a shiny new hat from the shop?`,
      `Want to start a Pomodoro focus timer together? We earn bonus coins when it finishes!`,
    ];
    return idleLines[Math.floor(Math.random() * idleLines.length)];
  }

  if (text.includes('hungry') || text.includes('eat') || text.includes('food') || text.includes('snack')) {
    return `Did someone say food?! My hunger is ${Math.round(pet.hunger)}/100—toss me a crispy fish from the backpack!`;
  }
  if (text.includes('bath') || text.includes('wash') || text.includes('clean') || text.includes('dirty')) {
    return `Hey, I'm super clean! Cleanliness is ${Math.round(pet.cleanliness)}/100—bubble baths are the best~`;
  }
  if (text.includes('work') || text.includes('job') || text.includes('coin') || text.includes('money')) {
    return `I've got ${pet.coins} coins stashed away! Ready to work at the bakery, courier hub, or coding desk anytime (ง •_•)ง`;
  }
  if (text.includes('joke') || text.includes('funny')) {
    return `Why do penguins never get lost? Because wherever they waddle, they're always chilling at peak cool! (≧▽≦)`;
  }
  if (text.includes('cheer') || text.includes('tired') || text.includes('stress')) {
    return `You're doing awesome! Hang in there—I'll be right here in the corner cheering you on ✨`;
  }
  if (text.includes('hi') || text.includes('hello') || text.includes('hey')) {
    return `Hey there! I'm ${pet.name} (Lv.${pet.level}, INT ${pet.intelligence} / Charm ${pet.charm}). Add an API key in Settings to unlock full LLM chat!`;
  }

  return `Gotcha! "${userMessage.slice(0, 24)}${userMessage.length > 24 ? '...' : ''}" — right now I'm ${describeActivity(pet.activity, pet.activityLabel)}. (Tip: Add a DeepSeek / OpenAI API key in Settings for live AI chat ✨)`;
}

function isLocalBaseUrl(baseUrl: string): boolean {
  try {
    const parsed = new URL(baseUrl.trim());
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1' ||
      parsed.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

export async function requestAIChat(req: AIChatRequest): Promise<AIChatResponse> {
  const { ai, pet, history, userMessage, proactive } = req;
  const hasApiKey = Boolean(ai.apiKey.trim());
  const localEndpoint = isLocalBaseUrl(ai.baseUrl);

  if (!ai.enabled || (!hasApiKey && !localEndpoint)) {
    return {
      reply: buildFallbackReply(req),
      fromFallback: true,
    };
  }

  if (!isAllowedAiBaseUrl(ai.baseUrl)) {
    return {
      reply: buildFallbackReply(req),
      fromFallback: true,
      error: 'Invalid AI Base URL: only http:// and https:// endpoints are allowed',
    };
  }

  const baseUrl = ai.baseUrl.trim().replace(/\/+$/, '');
  const endpoint = `${baseUrl}/chat/completions`;
  const nowStr = new Date().toLocaleString('en-US', { hour12: false });

  const systemPrompt = [
    ai.persona,
    '',
    '[Live Pet Status]',
    `- Name: ${pet.name} (${pet.gender === 'boy' ? 'Q-Boy' : 'Q-Girl'}, Lv.${pet.level})`,
    `- Local Time: ${nowStr}`,
    `- Current Activity: ${describeActivity(pet.activity, pet.activityLabel)}`,
    `- Stats: Hunger ${Math.round(pet.hunger)}/100, Cleanliness ${Math.round(pet.cleanliness)}/100, Mood ${Math.round(pet.mood)}/100, Energy ${Math.round(pet.energy)}/100, Health ${Math.round(pet.health)}/100`,
    `- Attributes: INT ${pet.intelligence}, Charm ${pet.charm}, Coins ${pet.coins}`,
    `- Equipped Accessory: ${pet.equippedAccessory ?? 'None'}`,
    'Naturally reflect the status above. Keep replies concise and lively (under 40 words) with no Markdown headings.',
  ].join('\n');

  const recentMessages = history
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-10)
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, 2000),
    }));

  const promptMessage = proactive
    ? '(System prompt: Based on your current stats and local time, proactively say hi, remind the user to hydrate/rest, or ask playfully for care in 1-2 short sentences.)'
    : userMessage.slice(0, 2000);

  // Avoid sending duplicate consecutive user messages if history already ends with this prompt
  const lastHistory = recentMessages[recentMessages.length - 1];
  const alreadyEndedWithPrompt =
    !proactive && lastHistory && lastHistory.role === 'user' && lastHistory.content === promptMessage;
  const conversationMessages = alreadyEndedWithPrompt
    ? recentMessages
    : [...recentMessages, { role: 'user' as const, content: promptMessage }];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (hasApiKey) {
      headers.Authorization = `Bearer ${ai.apiKey.trim()}`;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: ai.model.trim() || 'deepseek-chat',
        temperature: 0.85,
        max_tokens: 180,
        messages: [{ role: 'system', content: systemPrompt }, ...conversationMessages],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      return {
        reply: buildFallbackReply(req),
        fromFallback: true,
        error: `AI API returned ${response.status}: ${errBody.slice(0, 160)}`,
      };
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const reply = data.choices?.[0]?.message?.content?.trim();

    if (!reply) {
      return {
        reply: buildFallbackReply(req),
        fromFallback: true,
        error: 'AI returned an empty response',
      };
    }

    return { reply, fromFallback: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      reply: buildFallbackReply(req),
      fromFallback: true,
      error: `Request failed: ${message}`,
    };
  } finally {
    clearTimeout(timeout);
  }
}
