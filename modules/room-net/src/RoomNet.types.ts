export type RoomServerOptions = {
  /** 0 lets the OS choose a free port. */
  port: number;
  roomCode: string;
  roomName: string;
  token: string;
};

export type RoomServerInfo = {
  port: number;
  addresses: string[];
  lookupPort: number;
};

export type RoomTrackRegistration = {
  id: string;
  /** Absolute path of a file this app already downloaded. */
  path: string;
  contentType?: string;
};

export type RoomLookupResult = {
  found: boolean;
  host?: string;
  port?: number;
  token?: string;
  name?: string;
  code?: string;
  reason?: string;
  attempts?: number;
};

export type RoomServerStats = {
  requests: number;
  served: number;
  notFound: number;
  ranges: number;
  bytesServed: number;
  clients: number;
  tracks: number;
  lastPath: string;
  lastStatus: number;
};

export type RoomNetEvents = {
  clientConnected: (event: { clientId: string; remote: string }) => void;
  clientDisconnected: (event: { clientId: string }) => void;
  clientMessage: (event: { clientId: string; text: string }) => void;
  serverError: (event: { message: string }) => void;
};
