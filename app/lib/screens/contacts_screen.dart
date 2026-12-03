import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../models.dart';
import '../state/auth_state.dart';
import '../theme.dart';
import '../widgets.dart';

const maxContacts = 5;

/// Emergency contacts (FR6.4): 1 to 5 people who receive the GPS location
/// when an alert is not acknowledged.
class ContactsScreen extends StatefulWidget {
  const ContactsScreen({super.key});

  @override
  State<ContactsScreen> createState() => _ContactsScreenState();
}

class _ContactsScreenState extends State<ContactsScreen> {
  List<EmergencyContact>? _contacts;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final list = await context.read<ApiClient>().get('/contacts') as List;
      setState(() => _contacts = list.map((j) => EmergencyContact.fromJson(j)).toList());
    } catch (e) {
      setState(() => _error = e.toString());
    }
  }

  Future<void> _edit([EmergencyContact? c]) async {
    final saved = await showDialog<bool>(context: context, builder: (_) => _ContactDialog(contact: c));
    if (saved == true) _load();
  }

  Future<void> _delete(EmergencyContact c) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        title: Text('Remove ${c.name}?'),
        content: const Text('They will no longer receive emergency alerts.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(d, true), child: const Text('Remove')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await context.read<ApiClient>().delete('/contacts/${c.id}');
      _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final owner = context.read<AuthState>().user?.isOwner ?? false;
    final contacts = _contacts;
    final full = (contacts?.length ?? 0) >= maxContacts;

    return Scaffold(
      appBar: AppBar(title: const Text('Emergency contacts')),
      body: contacts == null
          ? Center(child: _error == null ? const CircularProgressIndicator() : Text(_error!))
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 96),
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(4, 0, 4, 16),
                  child: Text(
                      'If an alert is not acknowledged in time, these people get a message with the vehicle\'s '
                      'location, in priority order. ${contacts.length} of $maxContacts added.',
                      style: Theme.of(context).textTheme.bodySmall),
                ),
                if (contacts.isEmpty)
                  Card(
                    margin: const EdgeInsets.only(bottom: 12),
                    color: tint(context, criticalColor),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(radius),
                      side: BorderSide(color: criticalColor.withValues(alpha: 0.3)),
                    ),
                    child: ListTile(
                      leading: Icon(Icons.warning_amber_rounded, color: readable(context, criticalColor)),
                      title: const Text('Add at least one emergency contact'),
                      subtitle: const Text('Escalation cannot reach anyone until you do.'),
                    ),
                  ),
                if (contacts.isNotEmpty)
                  Group(children: [
                    for (final c in contacts)
                      ListTile(
                        minVerticalPadding: 12,
                        leading: Avatar(name: c.name),
                        title: Text(c.name),
                        subtitle: Text([
                          c.phone,
                          [
                            'Priority ${c.priority}',
                            if ((c.relationship ?? '').isNotEmpty) c.relationship!,
                          ].join(' · '),
                          if ((c.email ?? '').isNotEmpty) c.email!,
                        ].join('\n')),
                        onTap: owner ? () => _edit(c) : null,
                        trailing: owner
                            ? PopupMenuButton<String>(
                                icon: const Icon(Icons.more_horiz),
                                onSelected: (v) => v == 'edit' ? _edit(c) : _delete(c),
                                itemBuilder: (_) => const [
                                  PopupMenuItem(value: 'edit', child: Text('Edit')),
                                  PopupMenuItem(value: 'delete', child: Text('Remove')),
                                ],
                              )
                            : null,
                      ),
                    if (owner && !full) AddRow(icon: Icons.person_add_alt, label: 'Add contact', onTap: _edit),
                  ]),
                if (owner && contacts.isEmpty)
                  FilledButton.icon(
                    onPressed: _edit,
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                    icon: const Icon(Icons.person_add_alt),
                    label: const Text('Add contact'),
                  ),
              ],
            ),
    );
  }
}

class _ContactDialog extends StatefulWidget {
  const _ContactDialog({this.contact});
  final EmergencyContact? contact;

  @override
  State<_ContactDialog> createState() => _ContactDialogState();
}

class _ContactDialogState extends State<_ContactDialog> {
  final _form = GlobalKey<FormState>();
  late final _name = TextEditingController(text: widget.contact?.name);
  late final _phone = TextEditingController(text: widget.contact?.phone ?? '+92');
  late final _email = TextEditingController(text: widget.contact?.email);
  late final _relationship = TextEditingController(text: widget.contact?.relationship);
  late int _priority = widget.contact?.priority ?? 1;
  late bool _sms = widget.contact?.notifyBySms ?? true;
  bool _busy = false;
  String? _error;

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final body = {
      'name': _name.text.trim(),
      'phone': _phone.text.replaceAll(RegExp(r'[\s-]'), ''),
      'email': _email.text.trim().isEmpty ? null : _email.text.trim(),
      'relationship': _relationship.text.trim(),
      'priority': _priority,
      'notifyBySms': _sms,
    }..removeWhere((k, v) => v == null);
    try {
      final api = context.read<ApiClient>();
      widget.contact == null
          ? await api.post('/contacts', body)
          : await api.patch('/contacts/${widget.contact!.id}', body);
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.contact == null ? 'Add emergency contact' : 'Edit contact'),
      content: SizedBox(
        width: 400,
        child: Form(
          key: _form,
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              TextFormField(
                controller: _name,
                decoration: const InputDecoration(labelText: 'Name'),
                validator: (v) => (v ?? '').trim().isEmpty ? 'Required' : null,
              ),
              TextFormField(
                controller: _phone,
                decoration: const InputDecoration(labelText: 'Phone', helperText: 'International format, e.g. +923001234567'),
                keyboardType: TextInputType.phone,
                validator: (v) => RegExp(r'^\+[1-9]\d{7,14}$').hasMatch((v ?? '').replaceAll(RegExp(r'[\s-]'), ''))
                    ? null
                    : 'Use international format: +92…',
              ),
              TextFormField(controller: _relationship, decoration: const InputDecoration(labelText: 'Relationship (optional)')),
              TextFormField(
                controller: _email,
                decoration: const InputDecoration(labelText: 'Email (optional)'),
                keyboardType: TextInputType.emailAddress,
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<int>(
                initialValue: _priority,
                decoration: const InputDecoration(labelText: 'Priority'),
                items: [for (var i = 1; i <= maxContacts; i++) DropdownMenuItem(value: i, child: Text('$i'))],
                onChanged: (v) => setState(() => _priority = v ?? 1),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('SMS if they do not have the app'),
                value: _sms,
                onChanged: (v) => setState(() => _sms = v),
              ),
              if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ]),
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: _busy ? null : () => Navigator.pop(context, false), child: const Text('Cancel')),
        FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? 'Saving…' : 'Save')),
      ],
    );
  }
}
