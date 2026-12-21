--
-- PostgreSQL database dump
--

SET statement_timeout = 0;
SELECT pg_catalog.set_config('search_path', '', false);

CREATE SCHEMA analytics;

CREATE FUNCTION public.touch() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  -- CREATE TABLE inside a body is not a table; neither is this semicolon;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TABLE public.users (
    id uuid NOT NULL,
    email character varying(255) NOT NULL,
    first_name text,
    "displayName" text,
    zip text,
    birth_date date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tags text[]
);

COMMENT ON TABLE public.users IS 'People; one row each.
CREATE TABLE public.fake (id int);';

CREATE TABLE public.accounts (
    id bigint NOT NULL,
    plan character varying(20),
    description text,
    settings jsonb,
    created_at timestamp without time zone,
    renewed_at timestamp(3) without time zone
);

CREATE TABLE public.memberships (
    user_id uuid NOT NULL,
    account_id bigint NOT NULL,
    role text DEFAULT 'member'::text
);

CREATE TABLE public.notes (
    id integer NOT NULL,
    user_id uuid,
    body text
);

CREATE TABLE "analytics"."Events" (
    id bigint NOT NULL,
    account_id bigint,
    kind public.citext,
    contact text,
    occurred_at timestamp without time zone,
    CONSTRAINT "Events_pkey" PRIMARY KEY (id)
);

COPY public.users (id, email, first_name, "displayName", zip, birth_date, created_at, tags) FROM stdin;
11111111-1111-1111-1111-111111111111	ada@sentinel-mail.example	SENTINEL-ADA	Ada\tL	10001	1990-04-01	2026-01-02 10:00:00+00	{a,b}
22222222-2222-2222-2222-222222222222	bob@sentinel-mail.example	SENTINEL-BOB	\N	10002	1985-12-31	2026-03-05 09:30:00+00	\N
33333333-3333-3333-3333-333333333333	cy@sentinel-mail.example	\N	Line\nbreak	10003	\N	2026-06-30 23:59:59+00	{}
\.

COPY public.accounts (id, plan, description, settings, created_at, renewed_at) FROM stdin;
1	team	SENTINEL-LONG xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx	{"k": 1}	2026-01-01 00:00:00	2026-07-01 08:15:30.125
2	solo	\N	\N	2026-02-01 00:00:00	2026-03-01 00:00:00
3	team	Short	{}	\N	\N
\.

COPY public.memberships (user_id, account_id, role) FROM stdin;
11111111-1111-1111-1111-111111111111	1	owner
22222222-2222-2222-2222-222222222222	1	member
33333333-3333-3333-3333-333333333333	2	owner
\.

COPY public.notes (id, user_id, body) FROM stdin;
1	11111111-1111-1111-1111-111111111111	SENTINEL-NOTE call back about the invoice
2	\N	SENTINEL-NOTE2 tab\there and backslash \\ and octal \101 and hex \x42
\.

COPY analytics."Events" (id, account_id, kind, contact, occurred_at) FROM stdin;
1	1	signup	ada@sentinel-mail.example	2026-01-02 10:00:00
2	1	login	bob@sentinel-mail.example	2026-01-03 11:00:00
3	2	login	\N	2026-02-04 12:00:00
\.

COPY public.events_2026 (id, kind) FROM stdin;
1	SENTINEL-PARTITION
\.

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.notes
    ADD CONSTRAINT notes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.memberships
    ADD CONSTRAINT memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.memberships
    ADD CONSTRAINT memberships_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id);

ALTER TABLE ONLY public.notes
    ADD CONSTRAINT notes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

ALTER TABLE ONLY analytics."Events"
    ADD CONSTRAINT "Events_account_id_fkey" FOREIGN KEY (account_id) REFERENCES public.accounts(id);

--
-- PostgreSQL database dump complete
--
