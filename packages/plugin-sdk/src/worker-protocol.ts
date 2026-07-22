export type PluginWorkerRequest<TPayload = unknown> = {
  requestId: string;
  type: string;
  payload: TPayload;
};

export type PluginWorkerResponse<TResult = unknown> =
  | { requestId: string; status: "progress"; progress: number; message?: string }
  | { requestId: string; status: "done"; result: TResult }
  | { requestId: string; status: "error"; message: string };
