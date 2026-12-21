select name, default_version, installed_version
from pg_available_extensions
where name in ('pg_cron', 'pg_net');