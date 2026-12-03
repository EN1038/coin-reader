-- Content status: draft | pending_review | published | suspended | takedown
-- Writer submits for review; admin publishes.

alter type public.content_status add value if not exists 'pending_review';
