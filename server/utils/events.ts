import { createEventStream, type H3Event } from "h3";
const subscribers = new Set<ReturnType<typeof createEventStream>>();
const chatRooms = new Map<ReturnType<typeof createEventStream>, number>();
export function broadcastChat(roomId: number) {
  for (const [stream, id] of chatRooms)
    if (id === roomId)
      void stream.push({ event: "chat", data: "{}" }).catch(() => {
        chatRooms.delete(stream);
        subscribers.delete(stream);
      });
}
export function broadcast() {
  for (const stream of subscribers)
    void stream.push({ event: "update", data: "{}" }).catch(() => {
      subscribers.delete(stream);
      chatRooms.delete(stream);
    });
}
export function heartbeat() {
  for (const stream of subscribers)
    void stream.push({ event: "heartbeat", data: "{}" }).catch(() => {
      subscribers.delete(stream);
      chatRooms.delete(stream);
    });
}
export function subscribe(event: H3Event, roomId?: number) {
  const stream = createEventStream(event);
  subscribers.add(stream);
  if (roomId !== undefined) chatRooms.set(stream, roomId);
  stream.onClosed(() => {
    subscribers.delete(stream);
    chatRooms.delete(stream);
  });
  void stream.push({ event: "update", data: "{}" });
  return stream.send();
}
export async function closeStreams() {
  await Promise.allSettled([...subscribers].map((stream) => stream.close()));
  subscribers.clear();
  chatRooms.clear();
}
