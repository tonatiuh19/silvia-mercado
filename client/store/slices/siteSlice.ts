import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import type { BlogCategory, BlogPost, BlogPostSummary, PublicSiteResponse } from "@shared/api";
import { api, formatAxiosError } from "@/lib/api";

type State = {
  data: PublicSiteResponse | null;
  loading: boolean;
  error: string | null;
  posts: BlogPostSummary[];
  postsLoading: boolean;
  postsCategory: BlogCategory | "";
  post: BlogPost | null;
  postLoading: boolean;
  postError: string | null;
};

const initialState: State = { data: null, loading: false, error: null, posts: [], postsLoading: false, postsCategory: "", post: null, postLoading: false, postError: null };

export const fetchSite = createAsyncThunk("site/fetch", async (_: void, { rejectWithValue }) => {
  try {
    return (await api.get<PublicSiteResponse>("/public/site")).data;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
}, { condition: (_, { getState }) => !(getState() as { site: State }).site.loading });

export const fetchPosts = createAsyncThunk("site/posts", async (category: BlogCategory | "", { rejectWithValue }) => {
  try {
    return (await api.get<{ posts: BlogPostSummary[] }>("/public/blog", { params: category ? { category } : {} })).data.posts;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const fetchPost = createAsyncThunk("site/post", async (slug: string, { rejectWithValue }) => {
  try {
    return (await api.get<{ post: BlogPost }>(`/public/blog/${encodeURIComponent(slug)}`)).data.post;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e, "errors.notFound"));
  }
});

const siteSlice = createSlice({
  name: "site",
  initialState,
  reducers: {},
  extraReducers: (b) => {
    b.addCase(fetchSite.pending, (s) => {
      s.loading = true;
      s.error = null;
    })
      .addCase(fetchSite.fulfilled, (s, a) => {
        s.loading = false;
        s.data = a.payload;
      })
      .addCase(fetchSite.rejected, (s, a) => {
        s.loading = false;
        s.error = (a.payload as string) || "errors.network";
      })
      .addCase(fetchPosts.pending, (s, a) => {
        s.postsLoading = true;
        s.postsCategory = a.meta.arg;
      })
      .addCase(fetchPosts.fulfilled, (s, a) => {
        s.postsLoading = false;
        s.posts = a.payload;
      })
      .addCase(fetchPosts.rejected, (s) => {
        s.postsLoading = false;
      })
      .addCase(fetchPost.pending, (s) => {
        s.postLoading = true;
        s.postError = null;
        s.post = null;
      })
      .addCase(fetchPost.fulfilled, (s, a) => {
        s.postLoading = false;
        s.post = a.payload;
      })
      .addCase(fetchPost.rejected, (s, a) => {
        s.postLoading = false;
        s.postError = (a.payload as string) || "errors.notFound";
      });
  },
});

export default siteSlice.reducer;
