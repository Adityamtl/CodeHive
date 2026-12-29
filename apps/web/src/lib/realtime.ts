import { io, type Socket } from "socket.io-client";

import { SOCKET_URL } from "./env";

// The API owns Socket.IO — never proxy sockets through Next.js. One shared
// socket per tab keeps presence and chat cheap; each room view just joins and
// leaves its room channel.
let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io(SOCKET_URL, {
      withCredentials: true,
      autoConnect: false,
      transports: ["websocket", "polling"],
      reconnectionAttempts: 5,
      reconnectionDelay: 800,
      timeout: 10_000,
    });
  }

  return socket;
}
