--
-- PostgreSQL database dump for the aggregate tests
--

SET statement_timeout = 0;

CREATE TABLE public.accounts (
    id bigint NOT NULL,
    tier text,
    subscription jsonb
);

CREATE TABLE public.users (
    id bigint NOT NULL,
    plan text,
    bio text,
    email text,
    created_at timestamp with time zone NOT NULL
);

CREATE TABLE public.memberships (
    user_id bigint NOT NULL,
    account_id bigint NOT NULL
);

CREATE TABLE public.payments (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    amount numeric(12,2),
    paid_at timestamp with time zone NOT NULL
);

CREATE TABLE public.messages (
    id bigint NOT NULL,
    sender_id bigint NOT NULL,
    recipient_id bigint NOT NULL,
    sent_at timestamp with time zone NOT NULL
);

CREATE TABLE public.account_contacts (
    account_id bigint NOT NULL,
    login_alias text
);

CREATE TABLE public.events (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    occurred_at timestamp with time zone NOT NULL
);

CREATE TABLE public.invoices (
    id bigint NOT NULL,
    account_id bigint,
    amount numeric(12,2),
    issued_at timestamp with time zone NOT NULL
);

COPY public.accounts (id, tier, subscription) FROM stdin;
101	gold	\N
102	gold	\N
103	gold	\N
104	gold	\N
105	gold	\N
106	gold	\N
107	gold	\N
108	gold	\N
109	gold	\N
110	gold	\N
111	gold	\N
112	gold	\N
113	gold	\N
114	gold	\N
115	gold	\N
116	gold	\N
117	gold	\N
118	gold	\N
119	gold	\N
120	gold	\N
121	gold	\N
122	gold	\N
123	gold	\N
124	gold	\N
125	gold	\N
200	silver	\N
300	gold	{"id": "sub_1", "discounts": [{"coupon": {"id": "TESTCOUPON-QA"}}]}
\.

COPY public.users (id, plan, bio, email, created_at) FROM stdin;
9007199254740992	Pro	SECRET-BIO-TEXT lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet	person9007199254740992@example.com	2026-01-15 10:00:00+00
9007199254740993	Pro	SECRET-BIO-TEXT lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet	person9007199254740993@example.com	2026-01-15 11:00:00+00
1	Pro	SECRET-BIO-TEXT lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet	person1@example.com	2026-01-16 10:00:00+00
2	Pro	SECRET-BIO-TEXT lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet	person2@example.com	2026-01-17 10:00:00+00
3	Pro	SECRET-BIO-TEXT lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet	person3@example.com	2026-02-28 23:30:00-02
4	pro	SECRET-BIO-TEXT lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet	person4@example.com	2026-02-10 10:00:00+00
5	pro	SECRET-BIO-TEXT lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet	person5@example.com	2026-02-10 10:00:00+00
6	pro	SECRET-BIO-TEXT lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet lorem ipsum dolor sit amet	person6@example.com	2026-02-10 10:00:00+00
7	pro	\N	person7@example.com	2026-02-10 10:00:00+00
8	pro	\N	person8@example.com	2026-02-10 10:00:00+00
9	N/A	\N	person9@example.com	2026-03-05 10:00:00+00
10	N/A	\N	person10@example.com	2026-03-05 10:00:00+00
11	N/A	\N	person11@example.com	2026-03-05 10:00:00+00
12	N/A	\N	person12@example.com	2026-03-05 10:00:00+00
13	N/A	\N	person13@example.com	2026-03-05 10:00:00+00
14	n-a	\N	person14@example.com	2026-03-20 10:00:00+00
15	n-a	\N	person15@example.com	2026-03-20 10:00:00+00
16	n-a	\N	person16@example.com	2026-03-20 10:00:00+00
17	n-a	\N	person17@example.com	2026-03-20 10:00:00+00
18	n-a	\N	person18@example.com	2026-03-20 10:00:00+00
19	日本	\N	person19@example.com	2026-04-01 10:00:00+00
20	日本	\N	person20@example.com	2026-04-01 10:00:00+00
21	日本	\N	person21@example.com	2026-04-01 10:00:00+00
22	日本	\N	person22@example.com	2026-04-01 10:00:00+00
23	日本	\N	person23@example.com	2026-04-01 10:00:00+00
24	tiny	\N	person24@example.com	2026-05-01 10:00:00+00
25	tiny	\N	person25@example.com	2026-05-01 10:00:00+00
26	edge	\N	person26@example.com	2026-06-30 23:59:59+00
27	edge	\N	person27@example.com	2026-07-01 00:00:00+00
30	qa	\N	qa30@example.com	2026-08-01 10:00:00+00
31	qa	\N	qa31@example.com	2026-08-01 10:00:00+00
32	qa	\N	qa32@example.com	2026-08-01 10:00:00+00
33	qa	\N	qa33@example.com	2026-08-01 10:00:00+00
34	qa	\N	qa34@example.com	2026-08-01 10:00:00+00
\.

COPY public.memberships (user_id, account_id) FROM stdin;
1	101
2	102
3	103
4	104
5	105
6	106
7	107
8	108
9	109
10	110
11	111
12	112
13	113
14	114
15	115
16	116
17	117
18	118
19	119
20	120
21	121
22	122
23	123
24	124
25	125
1	200
30	300
31	300
32	300
33	300
34	300
\.

COPY public.payments (id, user_id, amount, paid_at) FROM stdin;
1	1	10.10	2026-03-01 12:00:00+00
2	1	20.20	2026-03-01 12:00:00+00
3	2	0.10	2026-03-01 12:00:00+00
4	4	0.20	2026-03-01 12:00:00+00
5	5	33.33	2026-03-01 12:00:00+00
6	9	1.07	2026-03-01 12:00:00+00
7	9	\N	2026-03-01 12:00:00+00
8	5	99.99	2026-07-02 12:00:00+00
\.

COPY public.messages (id, sender_id, recipient_id, sent_at) FROM stdin;
1	1	9	2026-04-02 12:00:00+00
2	2	9	2026-04-02 12:00:00+00
3	3	9	2026-04-02 12:00:00+00
4	4	9	2026-04-02 12:00:00+00
5	5	9	2026-04-02 12:00:00+00
6	1	2	2026-04-03 12:00:00+00
\.

COPY public.account_contacts (account_id, login_alias) FROM stdin;
101	owner101@example.com
102	owner102@example.com
103	owner103@example.com
110	qa-staff@example.com
\.

COPY public.events (id, user_id, occurred_at) FROM stdin;
1	1	2026-03-01 12:00:00+00
2	2	2026-03-01 12:00:00+00
3	3	2026-03-01 12:00:00+00
4	4	2026-03-01 12:00:00+00
5	5	2026-03-01 12:00:00+00
6	6	2026-03-01 12:00:00+00
7	7	2026-03-01 12:00:00+00
8	8	2026-03-01 12:00:00+00
9	9	2026-03-01 12:00:00+00
10	10	2026-03-01 12:00:00+00
11	30	2026-03-01 12:00:00+00
12	31	2026-03-01 12:00:00+00
13	32	2026-03-01 12:00:00+00
14	33	2026-03-01 12:00:00+00
15	34	2026-03-01 12:00:00+00
\.

COPY public.invoices (id, account_id, amount, issued_at) FROM stdin;
1	101	10.00	2026-03-01 12:00:00+00
2	102	10.00	2026-03-01 12:00:00+00
3	103	10.00	2026-03-01 12:00:00+00
4	104	10.00	2026-03-01 12:00:00+00
5	105	10.00	2026-03-01 12:00:00+00
6	110	10.00	2026-03-01 12:00:00+00
7	300	500.00	2026-03-01 12:00:00+00
8	\N	1.00	2026-03-01 12:00:00+00
\.

ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.memberships
    ADD CONSTRAINT memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.memberships
    ADD CONSTRAINT memberships_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id);

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.account_contacts
    ADD CONSTRAINT account_contacts_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id);

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id);
