import { useEffect } from "react";
import { invoke, listen } from "@/lib/ipc";
import type { RemoteRequest } from "@/lib/companion/protocol";
import { cutForPhones, phoneHands } from "@/lib/effects/phoneHands";
import { NotFound, SharedLibrary } from "@/lib/companion/sharedLibrary";
import { loadLocalCover } from "@/lib/local/covers";
import { isMainWindow } from "@/lib/runtime";
import { useExtrasStore } from "@/store/extrasStore";
import { addForGuest, answerChat } from "@/lib/stream/chat";
import { answerPhoneRequest, phoneRequests } from "@/lib/stream/phoneRequests";
import { answerKaraoke } from "@/lib/karaoke/nightGame";
import { QuizProblem } from "@/lib/quiz/party";
import { answerQuiz, quizCover } from "@/lib/quiz/partyGame";
import { useLibraryStore } from "@/store/libraryStore";
import { usePlayerStore } from "@/store/playerStore";
import { useServerStore } from "@/store/serverStore";

export async function answer(library: SharedLibrary, request: RemoteRequest): Promise<object> {
  const { queue, localActive, soloistStatus, playQueueItem, playLocalTracks, queueLocalTracks } = usePlayerStore.getState();
  switch (request.type) {
    case "queue":
      return library.queue(queue, localActive || soloistStatus === "connected", request);
    case "jump":
      playQueueItem(library.findQueued(queue, request));
      return {};
    case "browse":
      return library.browse(request);
    case "play": {
      const { tracks, options } = library.play(request);
      await playLocalTracks(tracks, options);
      return {};
    }
    case "enqueue": {
      const { track, where } = library.enqueue(request);
      const queued = await queueLocalTracks([track], where);
      return { queued };
    }
    case "guestAdd":
      return addForGuest(library.enqueue({ type: "enqueue", id: request.id }).track, library.playable());
    case "cover": {
      const { track, url } = library.findForCover(request.id, queue);
      return { cover: (track && (await loadLocalCover(track))) || url || null };
    }
    case "requests":
      return phoneRequests();
    case "answerRequest":
      await answerPhoneRequest(request.id, request.accept);
      return {};
    case "effects":
      return phoneHands(request.from, request.hands);
    case "cutPads":
      return cutForPhones();
    case "quiz":
      return answerQuiz(request);
    case "quizCover":
      return quizCover(request.round);
    case "karaoke":
      return answerKaraoke(request, (id) => library.song(id));
    case "stream":
      return { say: await answerChat(request, library.playable()) };
  }
}

export const openLibrary = () =>
  new SharedLibrary(() => {
    const { tracks, hiddenTracks, favorites, playlists, status } = useLibraryStore.getState();
    const { listeningHistory: history } = useExtrasStore.getState();
    const server = useServerStore.getState().server?.key;
    return { tracks, hiddenTracks, favorites, playlists, history, server, loading: tracks.length === 0 && status !== "ready" };
  });

/** Lets paired phones see and play the queue and library, and guests add songs. Only the main window has both, so it answers them. */
export function useSharedLibrary() {
  useEffect(() => {
    if (!isMainWindow()) return;
    const library = openLibrary();
    const listening = listen<{ id: number; request: RemoteRequest }>("glint-remote-request", async ({ payload: { id, request } }) => {
      const result = await answer(library, request).then(
        (body) => ({ ok: true, ...body }),
        (e) => ({ ok: false, error: e instanceof NotFound || e instanceof QuizProblem ? e.message : "Something went wrong on the computer." })
      );
      invoke("answer_remote_request", { id, answer: result }).catch(() => {});
    });
    return () => void listening.then((stop) => stop()).catch(() => {});
  }, []);
}
