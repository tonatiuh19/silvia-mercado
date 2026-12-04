import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import type { ContactRequest, CorporateRequest, LeadRequest } from "@shared/api";
import { api, formatAxiosError } from "@/lib/api";

type FormState = { submitting: boolean; error: string | null; done: boolean; result?: string };
const blank = (): FormState => ({ submitting: false, error: null, done: false });
type Key = "lead" | "newsletter" | "contact" | "corporate";
type State = Record<Key, FormState>;
const initialState: State = { lead: blank(), newsletter: blank(), contact: blank(), corporate: blank() };

export const submitLead = createAsyncThunk("forms/lead", async (body: LeadRequest, { rejectWithValue }) => {
  try {
    return (await api.post<{ status: string }>("/leads", body)).data.status;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const submitContact = createAsyncThunk("forms/contact", async (body: ContactRequest, { rejectWithValue }) => {
  try {
    await api.post("/contact", body);
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const submitCorporate = createAsyncThunk("forms/corporate", async (body: CorporateRequest, { rejectWithValue }) => {
  try {
    await api.post("/corporate", body);
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

const keyOfLead = (source: LeadRequest["source"]): Key => (source === "newsletter" ? "newsletter" : "lead");

const formsSlice = createSlice({
  name: "forms",
  initialState,
  reducers: {
    resetForm(s, a: { payload: Key }) {
      s[a.payload] = blank();
    },
  },
  extraReducers: (b) => {
    b.addCase(submitLead.pending, (s, a) => {
      s[keyOfLead(a.meta.arg.source)] = { submitting: true, error: null, done: false };
    })
      .addCase(submitLead.fulfilled, (s, a) => {
        s[keyOfLead(a.meta.arg.source)] = { submitting: false, error: null, done: true, result: a.payload };
      })
      .addCase(submitLead.rejected, (s, a) => {
        s[keyOfLead(a.meta.arg.source)] = { submitting: false, error: a.payload as string, done: false };
      });
    for (const [thunk, key] of [
      [submitContact, "contact"],
      [submitCorporate, "corporate"],
    ] as const) {
      b.addCase(thunk.pending, (s) => {
        s[key] = { submitting: true, error: null, done: false };
      })
        .addCase(thunk.fulfilled, (s) => {
          s[key] = { submitting: false, error: null, done: true };
        })
        .addCase(thunk.rejected, (s, a) => {
          s[key] = { submitting: false, error: a.payload as string, done: false };
        });
    }
  },
});

export const { resetForm } = formsSlice.actions;
export default formsSlice.reducer;
