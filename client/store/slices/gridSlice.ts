import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api, formatAxiosError } from "@/lib/api";

/** Server-side admin grids (api/index.ts GRID): one entry per grid id, last request wins. */
export type GridState = {
  rows: any[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  /** Set once the first answer (ok or error) arrived: before that the grid shows its skeleton. */
  loaded: boolean;
  error: string | null;
  /** Response headers some grids use (e.g. Mensajes' "new" tab counts). */
  meta: Record<string, string>;
  /** The query string this data belongs to. */
  query: string;
};

export const blankGrid: GridState = { rows: [], total: 0, page: 1, pageSize: 25, loading: false, loaded: false, error: null, meta: {}, query: "" };

export const fetchGrid = createAsyncThunk<
  { rows: any[]; total: number; page: number; page_size: number; meta: Record<string, string> },
  { id: string; path: string; query: string },
  { rejectValue: string }
>("grid/fetch", async ({ path, query }, { rejectWithValue }) => {
  try {
    const r = await api.get(`${path}${query ? `?${query}` : ""}`);
    const meta: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.headers ?? {})) if (k.startsWith("x-")) meta[k] = String(v);
    return { rows: r.data.rows ?? [], total: Number(r.data.total ?? 0), page: Number(r.data.page ?? 1), page_size: Number(r.data.page_size ?? 25), meta };
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

const gridSlice = createSlice({
  name: "grid",
  initialState: {} as Record<string, GridState & { requestId?: string }>,
  reducers: {},
  extraReducers: (b) => {
    b.addCase(fetchGrid.pending, (s, a) => {
      const g = (s[a.meta.arg.id] ??= { ...blankGrid });
      g.loading = true;
      g.error = null;
      g.requestId = a.meta.requestId;
    })
      .addCase(fetchGrid.fulfilled, (s, a) => {
        const g = s[a.meta.arg.id];
        if (!g || g.requestId !== a.meta.requestId) return; // a newer search already went out
        Object.assign(g, { rows: a.payload.rows, total: a.payload.total, page: a.payload.page, pageSize: a.payload.page_size, meta: a.payload.meta, loading: false, loaded: true, query: a.meta.arg.query });
      })
      .addCase(fetchGrid.rejected, (s, a) => {
        const g = s[a.meta.arg.id];
        if (!g || g.requestId !== a.meta.requestId) return;
        g.loading = false;
        g.loaded = true;
        g.error = a.payload ?? "errors.server";
      });
  },
});

export default gridSlice.reducer;
