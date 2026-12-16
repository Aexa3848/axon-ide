/**
 * Incremental streaming Finite-State Machine parser for Qwen 3/4, QwQ, and DeepSeek-R1
 * reasoning traces.
 *
 * Handles both:
 *  1) Dedicated `reasoning_content` deltas from llama.cpp / vLLM / Ollama
 *  2) Inline `<think>...</think>` XML tags split arbitrarily across SSE token boundaries
 *     (e.g., `<th` + `ink>` or `</thi` + `nk>`).
 */

const OPEN_TAG = '<think>';
const CLOSE_TAG = '</think>';

export interface ThinkParseDelta {
  thinkingDelta: string;
  contentDelta: string;
  isThinking: boolean;
  thinkingDurationMs: number;
}

function longestTagPrefixSuffix(text: string, tag: string): number {
  const lower = text.toLowerCase();
  const maxCheck = Math.min(text.length, tag.length - 1);
  for (let len = maxCheck; len >= 1; len--) {
    if (tag.startsWith(lower.slice(lower.length - len))) {
      return len;
    }
  }
  return 0;
}

export class ThinkStreamParser {
  private inThinkBlock = false;
  private carryBuffer = '';
  private thinkingStartedAt: number | null = null;
  private thinkingFinishedMs = 0;

  public get isThinking(): boolean {
    return this.inThinkBlock;
  }

  public getThinkingDurationMs(): number {
    if (this.inThinkBlock && this.thinkingStartedAt !== null) {
      return this.thinkingFinishedMs + (performance.now() - this.thinkingStartedAt);
    }
    return this.thinkingFinishedMs;
  }

  /**
   * Feed a dedicated `reasoning_content` chunk (when backend already separates reasoning).
   */
  public pushReasoning(text: string): ThinkParseDelta {
    if (!this.inThinkBlock) {
      this.inThinkBlock = true;
      this.thinkingStartedAt = performance.now();
    }
    return {
      thinkingDelta: text,
      contentDelta: '',
      isThinking: true,
      thinkingDurationMs: this.getThinkingDurationMs(),
    };
  }

  /**
   * Feed a regular `content` chunk, dynamically detecting `<think>` and `</think>` boundaries.
   */
  public pushContent(chunk: string): ThinkParseDelta {
    // If previous chunks came from `reasoning_content` without explicit inline tags,
    // receiving regular content closes the reasoning phase unless `<think>` starts it.
    if (
      this.inThinkBlock &&
      this.carryBuffer.length === 0 &&
      !chunk.toLowerCase().includes(CLOSE_TAG) &&
      this.startedViaDedicatedField
    ) {
      this.closeThinkTimer();
      this.inThinkBlock = false;
      this.startedViaDedicatedField = false;
    }

    let thinkingDelta = '';
    let contentDelta = '';
    let working = this.carryBuffer + chunk;
    this.carryBuffer = '';

    while (working.length > 0) {
      const lower = working.toLowerCase();

      if (!this.inThinkBlock) {
        const openIdx = lower.indexOf(OPEN_TAG);
        if (openIdx !== -1) {
          contentDelta += working.slice(0, openIdx);
          working = working.slice(openIdx + OPEN_TAG.length);
          this.inThinkBlock = true;
          this.startedViaDedicatedField = false;
          this.thinkingStartedAt = performance.now();
          continue;
        }

        // Hold any trailing partial prefix of `<think>` for the next chunk
        const partialLen = longestTagPrefixSuffix(working, OPEN_TAG);
        if (partialLen > 0) {
          contentDelta += working.slice(0, working.length - partialLen);
          this.carryBuffer = working.slice(working.length - partialLen);
        } else {
          contentDelta += working;
        }
        break;
      } else {
        const closeIdx = lower.indexOf(CLOSE_TAG);
        if (closeIdx !== -1) {
          thinkingDelta += working.slice(0, closeIdx);
          working = working.slice(closeIdx + CLOSE_TAG.length);
          this.closeThinkTimer();
          this.inThinkBlock = false;
          this.startedViaDedicatedField = false;
          // Trim single leading newline immediately after `</think>` for clean markdown rendering
          if (working.startsWith('\n')) {
            working = working.slice(1);
          }
          continue;
        }

        // Hold any trailing partial prefix of `</think>` for the next chunk
        const partialLen = longestTagPrefixSuffix(working, CLOSE_TAG);
        if (partialLen > 0) {
          thinkingDelta += working.slice(0, working.length - partialLen);
          this.carryBuffer = working.slice(working.length - partialLen);
        } else {
          thinkingDelta += working;
        }
        break;
      }
    }

    return {
      thinkingDelta,
      contentDelta,
      isThinking: this.inThinkBlock,
      thinkingDurationMs: this.getThinkingDurationMs(),
    };
  }

  private startedViaDedicatedField = false;

  public pushDedicatedReasoning(text: string): ThinkParseDelta {
    this.startedViaDedicatedField = true;
    return this.pushReasoning(text);
  }

  /**
   * Flush any remaining buffered characters at stream end.
   */
  public finalize(): ThinkParseDelta {
    let thinkingDelta = '';
    let contentDelta = '';

    if (this.carryBuffer.length > 0) {
      if (this.inThinkBlock) {
        thinkingDelta = this.carryBuffer;
      } else {
        contentDelta = this.carryBuffer;
      }
      this.carryBuffer = '';
    }

    if (this.inThinkBlock) {
      this.closeThinkTimer();
      this.inThinkBlock = false;
    }

    return {
      thinkingDelta,
      contentDelta,
      isThinking: false,
      thinkingDurationMs: this.thinkingFinishedMs,
    };
  }

  private closeThinkTimer(): void {
    if (this.thinkingStartedAt !== null) {
      this.thinkingFinishedMs += performance.now() - this.thinkingStartedAt;
      this.thinkingStartedAt = null;
    }
  }
}
