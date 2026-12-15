-- monobank: one place, totalled in hryvnia at the day's rate, whose parts
-- say which currency each of them is in:
-- [{"kind": "card", "name": "black", "amount": "12.34", "currency": "UAH"}]
--
-- No card number, IBAN or account id is saved. The token is an Edge
-- Function secret, MONOBANK_TOKEN.
insert into public.finance_accounts (slug, name, currency) values ('monobank', 'monobank', 'UAH');
