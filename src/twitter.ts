import { Rettiwt } from "rettiwt-api";

export interface AuthenticatedTwitterUser {
  id: string;
  userName: string;
  fullName: string;
}

export interface MentionTweet {
  id: string;
  fullText: string;
  createdAt: string;
  replyTo?: string;
  url: string;
  author: {
    id: string;
    userName: string;
    fullName: string;
  };
}

export interface PublishResult {
  tweetId: string;
  replyId?: string;
  mediaId: string;
}

export interface ReplyWithImageResult {
  tweetId: string;
  mediaId: string;
}

export class TwitterPublisher {
  private readonly client: Rettiwt;
  private mentionStreamStarted = false;
  private mentionQueue: MentionTweet[] = [];
  private queuedMentionIds = new Set<string>();

  public constructor(apiKey: string) {
    this.client = new Rettiwt({ apiKey });
  }

  public startMentionStream(userName: string, pollingInterval = 10_000): void {
    if (this.mentionStreamStarted) {
      return;
    }

    this.mentionStreamStarted = true;
    const normalizedUserName = userName.replace(/^@+/, "").toLowerCase();
    const mentionToken = `@${normalizedUserName}`;

    void (async () => {
      try {
        for await (const notification of this.client.user.notifications(
          pollingInterval,
        )) {
          const targetTweetIds = Array.from(
            new Set((notification.target ?? []).filter(Boolean)),
          );

          for (const tweetId of targetTweetIds) {
            if (this.queuedMentionIds.has(tweetId)) {
              continue;
            }

            const tweet = await this.client.tweet.details(tweetId);
            if (!tweet) {
              continue;
            }

            const fullText = tweet.fullText ?? "";
            if (!fullText.toLowerCase().includes(mentionToken)) {
              continue;
            }

            this.mentionQueue.push({
              id: tweet.id,
              fullText: tweet.fullText,
              createdAt: tweet.createdAt,
              replyTo: tweet.replyTo,
              url: tweet.url,
              author: {
                id: tweet.tweetBy.id,
                userName: tweet.tweetBy.userName,
                fullName: tweet.tweetBy.fullName,
              },
            });
            this.queuedMentionIds.add(tweet.id);
          }
        }
      } catch (error) {
        this.mentionStreamStarted = false;
        console.error("[bot] Error en stream de notificaciones:", error);
      }
    })();
  }

  public drainMentionQueue(count = 20): MentionTweet[] {
    const size = Math.min(Math.max(1, count), this.mentionQueue.length);
    const drained = this.mentionQueue.splice(0, size);
    for (const mention of drained) {
      this.queuedMentionIds.delete(mention.id);
    }

    return drained;
  }

  public async publish(
    tweetText: string,
    replyText: string,
    imagePath: string,
  ): Promise<PublishResult> {
    const mediaId = await this.client.tweet.upload(imagePath);
    const tweetId = await this.client.tweet.post({
      text: tweetText,
      media: [{ id: mediaId }],
    });

    if (!tweetId) {
      throw new Error("Rettiwt no devolvió el id del tweet principal.");
    }

    let replyId: string | undefined;
    if (replyText.trim()) {
      replyId = await this.client.tweet.post({
        text: replyText,
        replyTo: tweetId,
      });
    }

    return {
      tweetId,
      replyId,
      mediaId,
    };
  }

  public async getAuthenticatedUser(): Promise<AuthenticatedTwitterUser> {
    const user = await this.client.user.details();

    if (!user) {
      throw new Error("Rettiwt no devolvio el usuario autenticado.");
    }

    return {
      id: user.id,
      userName: user.userName,
      fullName: user.fullName,
    };
  }

  public async searchMentions(
    userName: string,
    sinceId?: string,
    count = 20,
  ): Promise<MentionTweet[]> {
    const normalizedUserName = userName.replace(/^@+/, "");
    const response = await this.client.tweet.search(
      {
        mentions: [normalizedUserName],
        sinceId,
      },
      Math.min(20, Math.max(1, count)),
    );

    return response.list.map((tweet) => ({
      id: tweet.id,
      fullText: tweet.fullText,
      createdAt: tweet.createdAt,
      replyTo: tweet.replyTo,
      url: tweet.url,
      author: {
        id: tweet.tweetBy.id,
        userName: tweet.tweetBy.userName,
        fullName: tweet.tweetBy.fullName,
      },
    }));
  }

  public async replyWithImage(
    replyToTweetId: string,
    text: string,
    imagePath: string,
  ): Promise<ReplyWithImageResult> {
    const mediaId = await this.client.tweet.upload(imagePath);
    const tweetId = await this.client.tweet.post({
      text,
      media: [{ id: mediaId }],
      replyTo: replyToTweetId,
    });

    if (!tweetId) {
      throw new Error("Rettiwt no devolvio el id del reply con imagen.");
    }

    return {
      tweetId,
      mediaId,
    };
  }
}
