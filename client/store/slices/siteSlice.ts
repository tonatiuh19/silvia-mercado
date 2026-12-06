import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import type { BlogCategory, BlogPost, BlogPostSummary, BlogTag, PublicSiteResponse } from "@shared/api";

export type BlogQuery = { category: BlogCategory | ""; tag: string; q: string; page: number };
export type PostSeo = { title: string; description: string; image: string | null; image_alt: string; json_ld: object };
import { api, formatAxiosError } from "@/lib/api";

type State = {
  data: PublicSiteResponse | null;
  loading: boolean;
  error: string | null;
  posts: BlogPostSummary[];
  postsTotal: number;
  postsTags: Array<BlogTag & { count: number }>;
  postsLoading: boolean;
  postsQuery: BlogQuery | null;
  post: BlogPost | null;
  related: BlogPostSummary[];
  seo: PostSeo | null;
  /** A renamed post: the slug it lives at now (the page replaces the URL). */
  redirect: string | null;
  postLoading: boolean;
  postError: string | null;
};

const initialState: State = { data: null, loading: false, error: null, posts: [], postsTotal: 0, postsTags: [], postsLoading: false, postsQuery: null, post: null, related: [], seo: null, redirect: null, postLoading: false, postError: null };

export const fetchSite = createAsyncThunk("site/fetch", async (_: void, { rejectWithValue }) => {
  try {
    return (await api.get<PublicSiteResponse>("/public/site")).data;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
}, { condition: (_, { getState }) => !(getState() as { site: State }).site.loading });

export const BLOG_PAGE_SIZE = 12;
export const fetchPosts = createAsyncThunk("site/posts", async (q: BlogQuery, { rejectWithValue }) => {
  try {
    const params: Record<string, string> = {};
    if (q.category) params.category = q.category;
    if (q.tag) params.tag = q.tag;
    if (q.q.trim()) params.q = q.q.trim();
    if (q.page > 1) params.page = String(q.page);
    return (await api.get<{ posts: BlogPostSummary[]; total: number; tags: Array<BlogTag & { count: number }> }>("/public/blog", { params })).data;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const fetchPost = createAsyncThunk("site/post", async (slug: string, { rejectWithValue }) => {
  try {
    return (await api.get<{ post?: BlogPost; related?: BlogPostSummary[]; seo?: PostSeo; redirect?: string }>(`/public/blog/${encodeURIComponent(slug)}`)).data;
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
        s.postsQuery = a.meta.arg;
      })
      .addCase(fetchPosts.fulfilled, (s, a) => {
        s.postsLoading = false;
        s.posts = a.payload.posts;
        s.postsTotal = a.payload.total;
        s.postsTags = a.payload.tags ?? [];
      })
      .addCase(fetchPosts.rejected, (s) => {
        s.postsLoading = false;
      })
      .addCase(fetchPost.pending, (s) => {
        s.postLoading = true;
        s.postError = null;
        s.post = null;
        s.related = [];
        s.seo = null;
        s.redirect = null;
      })
      .addCase(fetchPost.fulfilled, (s, a) => {
        s.postLoading = false;
        s.post = a.payload.post ?? null;
        s.related = a.payload.related ?? [];
        s.seo = a.payload.seo ?? null;
        s.redirect = a.payload.redirect ?? null;
      })
      .addCase(fetchPost.rejected, (s, a) => {
        s.postLoading = false;
        s.postError = (a.payload as string) || "errors.notFound";
      });
  },
});

export default siteSlice.reducer;
