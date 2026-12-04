// Иконки из макета MVP. ZIcon заменяет стандартный Icon: если для значка есть рисунок из макета,
// показывается он (линейная иконка 24×24), иначе обычная иконка Material.
import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

import 'icons_mvp.dart';

final Map<IconData, String> _mvp = {
  Icons.local_shipping_outlined: 'truck',
  Icons.check: 'check',
  Icons.check_circle: 'check',
  Icons.receipt_long_outlined: 'doc',
  Icons.description_outlined: 'doc',
  Icons.picture_as_pdf_outlined: 'pdf',
  Icons.close: 'x',
  Icons.search: 'search',
  Icons.account_balance_wallet_outlined: 'wallet',
  Icons.person_outline: 'user',
  Icons.badge_outlined: 'user',
  Icons.notifications_none: 'bell',
  Icons.lock_outline: 'lock',
  Icons.local_fire_department: 'fire',
  Icons.add: 'add',
  Icons.add_circle_outline: 'plus',
  Icons.help_outline: 'help',
  Icons.support_agent: 'help',
  Icons.dns_outlined: 'globe',
  Icons.delete_outline: 'trash',
  Icons.chevron_right: 'next',
  Icons.arrow_back: 'back',
  Icons.storefront_outlined: 'store',
  Icons.shopping_cart_outlined: 'cart',
  Icons.qr_code_scanner: 'qr',
  Icons.qr_code_2: 'qr',
  Icons.document_scanner_outlined: 'barcode',
  Icons.place_outlined: 'pin',
  Icons.photo_camera_outlined: 'camera',
  Icons.phone_outlined: 'phone',
  Icons.call: 'call',
  Icons.chat: 'wa',
  Icons.chat_bubble_outline: 'chat',
  Icons.inventory_2_outlined: 'box',
  Icons.grid_view_outlined: 'grid',
  Icons.view_list_outlined: 'list',
  Icons.dynamic_feed_outlined: 'feed',
  Icons.event_outlined: 'cal',
  Icons.edit_outlined: 'edit',
  Icons.edit: 'edit',
  Icons.visibility_outlined: 'eye',
  Icons.table_view_outlined: 'xls',
  Icons.settings_outlined: 'gear',
  Icons.logout: 'logout',
  Icons.bar_chart: 'chart',
  Icons.auto_awesome_outlined: 'spark',
  Icons.person_add_alt_1: 'add',
  Icons.sync: 'sync',
  Icons.local_offer_outlined: 'tag',
};

class ZIcon extends StatelessWidget {
  final IconData icon;
  final double? size;
  final Color? color;
  final String? semanticLabel;
  const ZIcon(this.icon, {super.key, this.size, this.color, this.semanticLabel});

  @override
  Widget build(BuildContext context) {
    final body = mvpIcons[_mvp[icon]];
    if (body == null) return Icon(icon, size: size, color: color, semanticLabel: semanticLabel);
    final t = IconTheme.of(context);
    final s = size ?? t.size ?? 24;
    final c = color ?? t.color ?? const Color(0xFF14201A);
    final pic = SvgPicture.string(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">$body</svg>',
      width: s * .92,
      height: s * .92,
      theme: SvgTheme(currentColor: c.withValues(alpha: c.a * (t.opacity ?? 1))),
    );
    return Semantics(label: semanticLabel, excludeSemantics: semanticLabel == null, child: SizedBox(width: s, height: s, child: Center(child: pic)));
  }
}
