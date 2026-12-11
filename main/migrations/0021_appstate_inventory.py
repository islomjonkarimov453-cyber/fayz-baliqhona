from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('main', '0020_appstate_costs'),
    ]

    operations = [
        migrations.AddField(
            model_name='appstate',
            name='inventory',
            field=models.JSONField(default=dict),
        ),
    ]
